import Dexie from "dexie";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, expect, it } from "vitest";
import type { NewRoundDraft, RoundDraft } from "../../src/domain/golf/draft";
import { emptyQuickCounts } from "../../src/domain/golf/round";
import {
  createDraftDatabase,
  createRoundDraftRepository,
} from "../../src/infrastructure/local/roundDrafts";
import {
  fixtureDate,
  fixtureSeason,
  fixtureSnapshot,
  practiceId,
} from "../fixtures/golf";

const scope = { teamId: "fixture-team", uid: "sample-player" };
const now = () => 1_790_000_000_000;
const openDatabases: Dexie[] = [];

function options() {
  return { indexedDB: new IDBFactory(), IDBKeyRange };
}

function track(db: Dexie) {
  openDatabases.push(db);
  return db;
}

function legacyDb(indexedDB: ReturnType<typeof options>) {
  const db = track(new Dexie("drafts-test", indexedDB));
  db.version(1).stores({
    roundDrafts: "[teamId+uid+roundId],[teamId+uid],syncState,updatedAt",
  });
  return db;
}

function blankDraft(number: number): NewRoundDraft {
  return {
    roundId: practiceId(number),
    seasonId: fixtureSeason,
    playedOn: fixtureDate,
    mode: "quick",
    courseSnapshot: fixtureSnapshot(),
    draftDetail: {
      mode: "quick",
      reportedGross: null,
      counts: emptyQuickCounts,
    },
    baseResultRevision: null,
    baseDetailRevision: null,
  };
}

function legacyDraft(number: number) {
  return {
    ...blankDraft(number),
    ...scope,
    kind: "practice",
    draftSchemaVersion: 1,
    createdAt: now(),
    updatedAt: now(),
    syncState: "editing",
    operationId: null,
    frozenSubmission: null,
    lastErrorCode: null,
    attemptCount: 0,
    lastAttemptAt: null,
  };
}

afterEach(() => {
  for (const db of openDatabases.splice(0)) db.close();
});

it("migrates legacy drafts and preserves scope across database reopen", async () => {
  const storage = options();
  const legacy = legacyDb(storage);
  const previous = legacyDraft(1);
  await legacy.table("roundDrafts").add(previous);
  legacy.close();

  const current = track(createDraftDatabase("drafts-test", storage));
  const owner = createRoundDraftRepository(current, scope, now);
  const anotherPlayer = createRoundDraftRepository(
    current,
    { ...scope, uid: "another-player" },
    now,
  );
  const anotherTeam = createRoundDraftRepository(
    current,
    { ...scope, teamId: "another-team" },
    now,
  );
  expect(await owner.get(previous.roundId)).toEqual({
    ...previous,
    draftSchemaVersion: 2,
    draftRevision: 0,
  });
  expect(await anotherPlayer.get(previous.roundId)).toBeNull();
  expect(await anotherTeam.list()).toEqual([]);
  await anotherPlayer.create(blankDraft(1));
  const { mode, playedOn, courseSnapshot } = previous;
  await owner.saveEdits(previous.roundId, 0, {
    mode,
    playedOn,
    courseSnapshot,
    draftDetail: { mode: "quick", reportedGross: 72, counts: emptyQuickCounts },
  });
  current.close();

  const reopened = track(createDraftDatabase("drafts-test", storage));
  expect(await createRoundDraftRepository(reopened, scope).list()).toEqual([
    expect.objectContaining({
      draftRevision: 1,
      draftDetail: expect.objectContaining({ reportedGross: 72 }),
    }),
  ]);
  expect(
    await createRoundDraftRepository(reopened, {
      ...scope,
      uid: "another-player",
    }).get(previous.roundId),
  ).toMatchObject({ draftRevision: 0, draftDetail: { reportedGross: null } });
  expect(reopened.tables.map((table) => table.name)).toEqual(["roundDrafts"]);
});

it("rolls back a failed migration without rewriting valid legacy data", async () => {
  const storage = options();
  const legacy = legacyDb(storage);
  const good = legacyDraft(1);
  const malformed = { ...legacyDraft(2), playedOn: "invalid" };
  await legacy.table("roundDrafts").bulkAdd([good, malformed]);
  legacy.close();

  const current = track(createDraftDatabase("drafts-test", storage));
  await expect(current.open()).rejects.toBeDefined();
  expect(await legacyDb(storage).table("roundDrafts").toArray()).toEqual([
    good,
    malformed,
  ]);
});

it("keeps partial back-nine edits and detects stale changes from a second tab", async () => {
  const storage = options();
  const owner = createRoundDraftRepository(
    track(createDraftDatabase("drafts-test", storage)),
    scope,
    now,
  );
  const otherTab = createRoundDraftRepository(
    track(createDraftDatabase("drafts-test", storage)),
    scope,
    now,
  );
  const setup: NewRoundDraft = {
    ...blankDraft(3),
    mode: "detailed",
    courseSnapshot: fixtureSnapshot("back9"),
    draftDetail: { mode: "detailed", holes: {} },
  };
  const draft = await owner.create(setup);
  const hole = {
    strokes: null,
    putts: null,
    fairway: "unknown",
    gir: null,
    penaltyStrokes: null,
  } as const;
  const edit = (
    strokes: number,
  ): Pick<
    RoundDraft,
    "mode" | "playedOn" | "courseSnapshot" | "draftDetail"
  > => ({
    mode: "detailed",
    playedOn: draft.playedOn,
    courseSnapshot: draft.courseSnapshot,
    draftDetail: { mode: "detailed", holes: { h10: { ...hole, strokes } } },
  });
  const writes = await Promise.allSettled([
    owner.saveEdits(draft.roundId, 0, edit(4)),
    otherTab.saveEdits(draft.roundId, 0, edit(5)),
  ]);
  expect(writes.filter((write) => write.status === "fulfilled")).toHaveLength(
    1,
  );
  expect(writes).toContainEqual(
    expect.objectContaining({
      status: "rejected",
      reason: expect.objectContaining({ code: "conflict" }),
    }),
  );
  await expect(owner.discard(draft.roundId, 0)).rejects.toMatchObject({
    code: "conflict",
  });
  await expect(
    owner.saveEdits(draft.roundId, 1, {
      ...edit(4),
      draftDetail: { mode: "detailed", holes: { h01: hole } },
    }),
  ).rejects.toMatchObject({ code: "invalid" });
  expect(await owner.get(draft.roundId)).toMatchObject({
    draftRevision: 1,
    draftDetail: { holes: { h10: { putts: null } } },
  });
  await otherTab.discard(draft.roundId, 1);
  expect(await owner.get(draft.roundId)).toBeNull();
});
