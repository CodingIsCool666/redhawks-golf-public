import Dexie from "dexie";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, expect, it } from "vitest";
import type { NewRoundDraft, RoundDraft } from "../../src/domain/golf/draft";
import { emptyQuickCounts } from "../../src/domain/golf/round";
import type { OfficialRound } from "../../src/domain/golf/round";
import { officialRoundId } from "../../src/domain/golf/values";
import {
  createDraftDatabase,
  createRoundDraftRepository,
  nextDraftAttempt,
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

it("keeps official and practice drafts together and reopens official detail for a changed result", async () => {
  const db = track(createDraftDatabase("drafts-test", options()));
  const owner = createRoundDraftRepository(db, scope, now);
  const practice = await owner.create(blankDraft(3));
  const id = officialRoundId("fixture-event", "fixture-round", scope.uid);
  const input = {
    ...blankDraft(4),
    kind: "tournament" as const,
    roundId: id,
    baseResultRevision: 1,
    baseDetailRevision: 0,
    draftDetail: {
      mode: "quick" as const,
      reportedGross: 76,
      counts: emptyQuickCounts,
    },
  };
  const official = await owner.create(input);
  const editing = await owner.saveEdits(id, official.draftRevision, {
    ...input,
    playedOn: "2026-10-01",
  });
  expect(editing.playedOn).toBe(fixtureDate);
  const pending = await owner.freeze(id, editing.draftRevision, "official-1");
  const syncing = await owner.startSync(id, pending.draftRevision);
  if (!syncing) throw new Error("Expected a claimed official scorecard.");
  const conflict = await owner.recordSyncFailure(
    id,
    syncing.draftRevision,
    "conflict",
    "coach-result-changed",
  );
  if (!conflict) throw new Error("Expected a retained conflict draft.");
  const slot: OfficialRound = {
    schemaVersion: 1,
    recordState: "active",
    kind: "tournament",
    id,
    seasonId: fixtureSeason,
    playerId: scope.uid,
    playedOn: fixtureDate,
    eventId: "fixture-event",
    eventRoundId: "fixture-round",
    eventSequence: 1,
    courseSnapshot: input.courseSnapshot,
    groupAtPlay: null,
    lastCorrectionId: null,
    createdBy: "coach",
    createdAt: 1,
    updatedAt: 2,
    resultUpdatedAt: 2,
    resultRevision: 2,
    result: {
      outcome: "completed",
      grossScore: 72,
      confirmedAt: 2,
      confirmedBy: "coach",
      source: "coach",
      externalKey: null,
    },
    supplemental: {
      status: "absent",
      detail: { mode: "none" },
      detailRevision: 0,
      detailUpdatedAt: null,
      detailUpdatedBy: null,
    },
  };
  await expect(
    owner.reopenOfficialReview(id, conflict.draftRevision, {
      ...slot,
      playedOn: "2026-10-01",
    }),
  ).rejects.toMatchObject({ code: "conflict" });
  const review = await owner.reopenOfficialReview(
    id,
    conflict.draftRevision,
    slot,
  );
  expect(review).toMatchObject({
    kind: "tournament",
    baseResultRevision: 2,
    baseDetailRevision: 0,
    syncState: "editing",
    frozenSubmission: null,
    draftDetail: { reportedGross: 76 },
  });
  expect(await owner.get(practice.roundId)).toEqual(practice);
  expect(
    await createRoundDraftRepository(
      db,
      { ...scope, uid: "teammate" },
      now,
    ).get(id),
  ).toBeNull();
});

it("freezes a validated score, lets one tab send it and clears only the matching attempt", async () => {
  const storage = options();
  let currentTime = now();
  const clock = () => currentTime;
  const owner = createRoundDraftRepository(
    track(createDraftDatabase("drafts-test", storage)),
    scope,
    clock,
  );
  const otherTab = createRoundDraftRepository(
    track(createDraftDatabase("drafts-test", storage)),
    scope,
    clock,
  );
  const input = blankDraft(5);
  const first = await owner.create(input);
  await expect(
    owner.freeze(first.roundId, 0, "operation-5"),
  ).rejects.toMatchObject({ code: "invalid" });
  const edited = await owner.saveEdits(first.roundId, 0, {
    ...input,
    draftDetail: {
      mode: "quick",
      reportedGross: 76,
      counts: emptyQuickCounts,
    },
  });
  const pending = await owner.freeze(
    first.roundId,
    edited.draftRevision,
    "operation-5",
  );
  expect(pending).toMatchObject({
    syncState: "pending",
    frozenSubmission: { detail: { reportedGross: 76 } },
  });
  await expect(
    otherTab.saveEdits(first.roundId, pending.draftRevision, input),
  ).rejects.toMatchObject({ code: "conflict" });
  const attempts = await Promise.all([
    owner.startSync(first.roundId, pending.draftRevision),
    otherTab.startSync(first.roundId, pending.draftRevision),
  ]);
  const firstAttempt = attempts.find((attempt) => attempt !== null);
  expect(attempts.filter((attempt) => attempt !== null)).toHaveLength(1);
  if (!firstAttempt) throw new Error("The draft was not claimed for sync.");
  expect(
    await otherTab.startSync(first.roundId, firstAttempt.draftRevision, true),
  ).toBeNull();
  const failed = await owner.recordSyncFailure(
    first.roundId,
    firstAttempt.draftRevision,
    "failedRetryable",
    "unavailable",
  );
  if (!failed) throw new Error("The sync failure was not recorded.");
  expect(nextDraftAttempt(failed)).toBe(currentTime + 1_000);
  expect(await owner.startSync(first.roundId, failed.draftRevision)).toBeNull();
  currentTime += 1_000;
  const retry = await otherTab.startSync(first.roundId, failed.draftRevision);
  if (!retry) throw new Error("The due attempt was not claimed.");
  expect(retry.frozenSubmission).toEqual(pending.frozenSubmission);
  expect(
    await owner.finishSync(first.roundId, firstAttempt.draftRevision),
  ).toBe(false);
  expect(await otherTab.finishSync(first.roundId, retry.draftRevision)).toBe(
    true,
  );
  expect(await owner.get(first.roundId)).toBeNull();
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
