import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { deleteApp, initializeApp } from "firebase/app";
import type { FirebaseApp } from "firebase/app";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from "@firebase/rules-unit-testing";
import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocsFromServer,
  initializeFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  copyCourseSnapshot,
  customPracticeSnapshot,
} from "../../src/domain/golf/course";
import { summarizeEventSlots } from "../../src/domain/golf/event";
import { golfMetrics } from "../../src/domain/golf/metrics";
import { emptyQuickCounts, scoreOnlyDetail } from "../../src/domain/golf/round";
import { holeKey, officialRoundId } from "../../src/domain/golf/values";
import { createCourseLibrary } from "../../src/infrastructure/firebase/courseLibrary";
import { createEventRepository } from "../../src/infrastructure/firebase/eventRepository";
import { createOfficialRoundRepository } from "../../src/infrastructure/firebase/officialRoundRepository";
import { createPracticeRepository } from "../../src/infrastructure/firebase/practiceRepository";
import { createSeasonExportService } from "../../src/infrastructure/firebase/seasonExport";
import {
  fixtureDate,
  fixtureDetailed,
  fixtureSeason,
  fixtureSegment,
  fixtureSnapshot,
  fixtureSubmission,
} from "../fixtures/golf";

const team = "golf-rules-team";
const player = "golf-player";
const other = "golf-other";
const coach = "golf-coach";
const recoveryObservation = {
  upAndDown: false,
  proximityFeet: 0,
  strokesInside160: 3,
};
const fullShortGameCard = Object.fromEntries(
  fixtureSnapshot().holeNumbers.map((hole) => [
    holeKey(hole),
    recoveryObservation,
  ]),
);
const clock = () => new Date("2026-09-25T18:00:00Z");
let environment: RulesTestEnvironment | undefined;
const apps: FirebaseApp[] = [];

function dbFor(uid: string, verified = true) {
  if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080")
    throw new Error("Run through test:rules.");
  const app = initializeApp(
    { projectId: "demo-redhawks-golf" },
    "golf-rules-" + apps.length,
  );
  apps.push(app);
  const db = initializeFirestore(app, {});
  connectFirestoreEmulator(db, "127.0.0.1", 8080, {
    mockUserToken: { sub: uid, email_verified: verified },
  });
  return db;
}

beforeAll(async () => {
  if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080")
    throw new Error("Run through test:rules.");
  environment = await initializeTestEnvironment({
    projectId: "demo-redhawks-golf",
    firestore: {
      host: "127.0.0.1",
      port: 8080,
      rules: await readFile(
        new URL("../../firestore.rules", import.meta.url),
        "utf8",
      ),
    },
  });
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const ref = doc(db, "teams", team);
    const audit = {
      schemaVersion: 1,
      createdBy: coach,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, {
      ...audit,
      name: "Golf Rules Team",
      timezone: "America/Chicago",
      activeSeasonId: fixtureSeason,
      rankingVisibility: "coachOnly",
      activePolicyId: null,
    });
    await setDoc(doc(ref, "seasons", fixtureSeason), {
      ...audit,
      name: "Fall",
      startsOn: "2026-08-20",
      endsOn: "2026-11-30",
      status: "active",
    });
    await setDoc(doc(ref, "seasons", "golf-archive"), {
      ...audit,
      name: "Past",
      startsOn: "2025-08-20",
      endsOn: "2025-11-30",
      status: "archived",
    });
    for (const uid of [player, other, coach, "golf-revoked"]) {
      await setDoc(doc(ref, "members", uid), {
        ...audit,
        uid,
        status: uid === "golf-revoked" ? "revoked" : "active",
        role: uid === coach ? "coach" : "player",
        group: "unassigned",
        joinedAt: serverTimestamp(),
        approvedBy: coach,
        revokedBy: uid === "golf-revoked" ? coach : null,
        revokedAt: uid === "golf-revoked" ? serverTimestamp() : null,
      });
    }
    await setDoc(doc(db, "teams/golf-other-team/members/foreign-coach"), {
      ...audit,
      uid: "foreign-coach",
      status: "active",
      role: "coach",
      group: "unassigned",
      joinedAt: serverTimestamp(),
      approvedBy: "foreign-coach",
      revokedBy: null,
      revokedAt: null,
    });
  });
});

const slotEventId = "slot-fixture-event";

async function seedSlotRound(
  roundId: string,
  seasonId = fixtureSeason,
  type = "qualifier",
) {
  if (!environment) throw new Error("Rules emulator unavailable.");
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const audit = {
      schemaVersion: 1,
      createdBy: coach,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const eventId = slotEventId + "-" + roundId;
    await setDoc(doc(db, "teams", team, "events", eventId), {
      ...audit,
      name: "Fictional Stroke Play",
      seasonId,
      type,
      format: "individualStrokePlay",
      status: "open",
    });
    await setDoc(doc(db, "teams", team, "eventRounds", roundId), {
      ...audit,
      eventId,
      seasonId,
      sequence: 1,
      playedOn: seasonId === fixtureSeason ? fixtureDate : "2025-09-15",
      courseSnapshot: fixtureSnapshot(),
      setupLockedAt: null,
      status: "open",
    });
    if (type === "tournament")
      for (const uid of [player, other]) {
        await setDoc(doc(db, "teams", team, "roster", uid), {
          ...audit,
          uid,
          displayName: uid === player ? "Sample Player" : "Another Player",
          group: "varsity",
          active: true,
        });
      }
  });
  const db = dbFor(coach);
  const events = createEventRepository(db, team);
  const round = await events.getRound(roundId);
  if (!round) throw new Error("Expected a round fixture.");
  return { db, events, round };
}

it("exports approved season records through separate player and coach scopes", async () => {
  if (!environment) throw new Error("Rules emulator unavailable.");
  const playerDb = dbFor(player);
  const coachDb = dbFor(coach);
  const length = 18;
  const snapshot = fixtureSnapshot();
  const first = {
    ...fixtureSubmission(801, player, 70),
    courseSnapshot: customPracticeSnapshot({
      courseName: '=1+1, "North"',
      teeLabel: null,
      segmentKey: snapshot.segmentKey,
      holeNumbers: snapshot.holeNumbers,
      pars: snapshot.pars,
    }),
  };
  const second = fixtureSubmission(802, other);
  const signal = new AbortController().signal;
  const owner = createSeasonExportService(playerDb, team);
  const teamExport = createSeasonExportService(coachDb, team);
  const playerAccount = { uid: player, role: "player" } as const;
  const coachAccount = { uid: coach, role: "coach" } as const;
  const season = { seasonId: fixtureSeason, kind: "practice", length } as const;
  try {
    await createPracticeRepository(playerDb, team, clock).savePractice(
      player,
      first,
    );
    await createPracticeRepository(dbFor(other), team, clock).savePractice(
      other,
      second,
    );
    expect(await owner.seasons(playerAccount, signal)).toEqual([
      { id: fixtureSeason, name: "Fall" },
      { id: "golf-archive", name: "Past" },
    ]);
    const csv = await owner.prepare(
      playerAccount,
      { ...season, format: "csv" },
      signal,
    );
    expect(csv.recordCount).toBe(1);
    expect(csv.content).toContain('"Text =1+1, ""North"""');
    expect(csv.content).toContain(",70,-2,");
    expect(csv.content).not.toContain(second.roundId);
    expect(csv.content).not.toContain("Player ID");

    const personal = await owner.prepare(
      playerAccount,
      { ...season, format: "json" },
      signal,
    );
    expect(JSON.parse(personal.content)).toMatchObject({
      audience: "player",
      counts: { rounds: 1 },
      collections: { rounds: [{ id: first.roundId, data: { strokes: 70 } }] },
    });
    await expect(
      owner.prepare(
        { uid: player, role: "coach" },
        { ...season, format: "json" },
        signal,
      ),
    ).rejects.toMatchObject({ code: "access" });
    await expect(
      owner.prepare(
        { uid: other, role: "player" },
        { ...season, format: "csv" },
        signal,
      ),
    ).rejects.toMatchObject({ code: "permission-denied" });

    const backup = await teamExport.prepare(
      coachAccount,
      { ...season, format: "json" },
      signal,
    );
    const { checksum, ...packageData } = JSON.parse(backup.content) as Record<
      string,
      unknown
    >;
    expect(packageData).toMatchObject({
      exportVersion: 1,
      audience: "coach",
      teamId: team,
      seasonId: fixtureSeason,
      counts: { rounds: 2 },
      collections: {
        rounds: expect.arrayContaining([
          expect.objectContaining({
            id: first.roundId,
            data: expect.objectContaining({
              courseSnapshot: expect.objectContaining({
                courseName: '=1+1, "North"',
              }),
              createdAt: expect.stringMatching(/\.\d{9}Z$/),
            }),
          }),
          expect.objectContaining({ id: second.roundId }),
        ]),
      },
    });
    expect(packageData).not.toHaveProperty("collections.roster");
    expect(packageData).not.toHaveProperty("collections.members");
    expect(checksum).toBe(
      createHash("sha256").update(JSON.stringify(packageData)).digest("hex"),
    );
  } finally {
    await environment.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      const fixture = writeBatch(db);
      fixture.delete(doc(db, "teams", team, "rounds", first.roundId));
      fixture.delete(doc(db, "teams", team, "rounds", second.roundId));
      await fixture.commit();
    });
  }
});

it("limits assigned-round access and protects coach results while players save detail", async () => {
  const id = "player-scorecard";
  const { db, events, round } = await seedSlotRound(id);
  await events.confirmRoundEntries(coach, id, [player, other], round.updatedAt);
  await events.createOfficialSlot(coach, id, player);
  await events.createOfficialSlot(coach, id, other);

  const owner = dbFor(player);
  const teammate = dbFor(other);
  const repository = createOfficialRoundRepository(owner, team, clock);
  const slotId = officialRoundId(round.eventId, round.id, player);
  const ownerRef = doc(owner, "teams", team, "rounds", slotId);
  const otherRef = doc(teammate, "teams", team, "rounds", slotId);
  const page = await repository.listPlayerSlots(player, fixtureSeason, null);
  expect(page.invalidCount).toBe(0);
  expect(page.records.map((slot) => slot.id)).toContain(slotId);
  expect(page.records.every((slot) => slot.playerId === player)).toBe(true);
  const individualStats = await repository.listOfficialRounds(
    fixtureSeason,
    "qualifier",
    player,
    null,
  );
  expect(individualStats.records.map((slot) => slot.id)).toContain(slotId);
  await expect(
    repository.listOfficialRounds(fixtureSeason, "qualifier", null, null),
  ).rejects.toMatchObject({ code: "permission-denied" });
  await expect(
    repository.listOfficialRounds(fixtureSeason, "qualifier", other, null),
  ).rejects.toMatchObject({ code: "permission-denied" });
  const coachStats = await createOfficialRoundRepository(
    db,
    team,
    clock,
  ).listOfficialRounds(fixtureSeason, "qualifier", null, null);
  expect(coachStats.records.map((slot) => slot.id)).toEqual(
    expect.arrayContaining([slotId, officialRoundId(round.eventId, id, other)]),
  );
  expect((await repository.getAssignedRound(player, slotId))?.event.id).toBe(
    round.eventId,
  );
  await expect(
    repository.listPlayerSlots(other, fixtureSeason, null),
  ).rejects.toMatchObject({ code: "permission-denied" });
  await assertFails(getDocFromServer(otherRef));

  const patch = {
    detail: scoreOnlyDetail(75),
    detailRevision: 1,
    detailUpdatedBy: player,
    detailUpdatedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await assertFails(updateDoc(otherRef, patch));
  await assertFails(updateDoc(doc(db, "teams", team, "rounds", slotId), patch));
  await assertFails(updateDoc(ownerRef, { ...patch, resultRevision: 1 }));
  await assertFails(updateDoc(ownerRef, { ...patch, "result.grossScore": 75 }));
  await assertFails(updateDoc(ownerRef, { ...patch, playedOn: "2026-09-19" }));
  await assertFails(
    updateDoc(ownerRef, { ...patch, "courseSnapshot.teeLabel": "Another tee" }),
  );
  await assertFails(updateDoc(ownerRef, { ...patch, detailRevision: 2 }));
  await assertFails(updateDoc(ownerRef, { ...patch, detailUpdatedBy: other }));

  const first = {
    roundId: slotId,
    playerId: player,
    seasonId: fixtureSeason,
    playedOn: round.playedOn,
    courseSnapshot: round.courseSnapshot,
    detail: fixtureDetailed(),
    baseResultRevision: 0,
    baseDetailRevision: 0,
  };
  await repository.saveDetail(player, first);
  await repository.saveDetail(player, first);
  expect(
    (await repository.getAssignedRound(player, slotId))?.slot,
  ).toMatchObject({
    result: { outcome: "pending", grossScore: null },
    resultRevision: 0,
    supplemental: { status: "unconfirmed", detailRevision: 1 },
  });

  const confirmed = { outcome: "completed", grossScore: 72 } as const;
  const resultPatch = {
    result: {
      ...confirmed,
      confirmedBy: coach,
      confirmedAt: serverTimestamp(),
      source: "coach",
      externalKey: null,
    },
    resultRevision: 1,
    resultUpdatedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const coachSlot = doc(db, "teams", team, "rounds", slotId);
  await assertFails(updateDoc(ownerRef, resultPatch));
  await assertFails(
    updateDoc(coachSlot, { ...resultPatch, detailRevision: 2 }),
  );
  await assertFails(
    updateDoc(coachSlot, {
      ...resultPatch,
      result: { ...resultPatch.result, confirmedBy: other },
    }),
  );
  await assertFails(
    updateDoc(coachSlot, {
      ...resultPatch,
      result: { ...resultPatch.result, source: "csv" },
    }),
  );
  const coachResults = createOfficialRoundRepository(db, team, clock);
  await coachResults.confirmResult(coach, slotId, confirmed);
  const beforeRetry = (await repository.getAssignedRound(player, slotId))?.slot;
  expect(beforeRetry?.supplemental).toMatchObject({
    status: "mismatch",
    detailRevision: 1,
    detail: first.detail,
  });
  await coachResults.confirmResult(coach, slotId, confirmed);
  expect((await repository.getAssignedRound(player, slotId))?.slot).toEqual(
    beforeRetry,
  );
  await expect(
    coachResults.confirmResult(coach, slotId, { ...confirmed, grossScore: 71 }),
  ).rejects.toMatchObject({ code: "conflict" });
  await assertFails(
    updateDoc(coachSlot, {
      ...resultPatch,
      result: { ...resultPatch.result, grossScore: 71 },
    }),
  );

  const teammateSlotId = officialRoundId(round.eventId, round.id, other);
  const teammateSlot = doc(db, "teams", team, "rounds", teammateSlotId);
  await assertFails(
    updateDoc(teammateSlot, {
      ...resultPatch,
      result: { ...resultPatch.result, outcome: "dq" },
    }),
  );
  await coachResults.confirmResult(coach, teammateSlotId, {
    outcome: "dns",
    grossScore: null,
  });
  const scored = await events.listOfficialSlots(round, "qualifier");
  await expect(
    events.getOfficialSlots(round, "qualifier", [other, player]),
  ).resolves.toEqual(
    [teammateSlotId, slotId].map((key) =>
      scored.records.find((record) => record.id === key),
    ),
  );
  await expect(
    createEventRepository(owner, team).getOfficialSlots(round, "qualifier", [
      player,
      other,
    ]),
  ).rejects.toMatchObject({ code: "permission-denied" });
  expect(
    scored.records.find((record) => record.id === teammateSlotId)?.result,
  ).toMatchObject({ outcome: "dns", grossScore: null });
  expect(
    golfMetrics(scored.records, {
      seasonId: fixtureSeason,
      length: 18,
      kind: "qualifier",
      eligibleEventRoundIds: new Set([id]),
    }).scoringAverage,
  ).toMatchObject({ value: 72, denominator: 1 });
  const reviewed = {
    ...first,
    detail: scoreOnlyDetail(77),
    baseDetailRevision: 1,
  };
  await expect(repository.saveDetail(player, reviewed)).rejects.toMatchObject({
    code: "conflict",
  });

  const parent = await events.getEvent(round.eventId);
  if (!parent) throw new Error("Expected a parent event.");
  await events.setStatus(
    { kind: "event", id: parent.id },
    "closed",
    parent.updatedAt,
  );
  await repository.saveDetail(player, { ...reviewed, baseResultRevision: 1 });
  const saved = (await repository.getAssignedRound(player, slotId))?.slot;
  expect(saved).toMatchObject({
    result: { outcome: "completed", grossScore: 72 },
    resultRevision: 1,
    supplemental: {
      status: "mismatch",
      detailRevision: 2,
      detail: { reportedGross: 77 },
    },
  });
  const closed = await events.getEvent(parent.id);
  if (!closed) throw new Error("Expected a closed event.");
  await events.setStatus(
    { kind: "event", id: parent.id },
    "open",
    closed.updatedAt,
  );
  const reopened = await events.getEvent(parent.id);
  if (!reopened) throw new Error("Expected a reopened event.");
  await events.setStatus(
    { kind: "event", id: parent.id },
    "cancelled",
    reopened.updatedAt,
  );
  await assertFails(updateDoc(ownerRef, { ...patch, detailRevision: 3 }));
});

it("shares current tournament selections without sharing private entrants or scores", async () => {
  const id = "shared-lineup";
  const { db, events, round } = await seedSlotRound(
    id,
    fixtureSeason,
    "tournament",
  );
  const viewer = dbFor(player);
  const calendar = createEventRepository(viewer, team);
  const lineup = (source: typeof db) =>
    doc(source, "teams", team, "tournamentLineups", id);
  expect(
    (await calendar.listTournaments(fixtureSeason, null)).records.map(
      (item) => item.id,
    ),
  ).toContain(round.eventId);
  expect((await calendar.listRounds(round.eventId, null)).records[0]?.id).toBe(
    id,
  );
  await assertFails(calendar.listTournaments("golf-archive", null));
  const qualifier = await seedSlotRound("private-qualifier");
  await assertFails(calendar.listRounds(qualifier.round.eventId, null));
  await assertFails(calendar.getLineup(qualifier.round.id));
  expect(await calendar.getLineup(id)).toBeNull();
  const payload = {
    schemaVersion: 1,
    updatedAt: serverTimestamp(),
    playerIds: [other],
    displayNames: ["Another Player"],
  };
  await assertFails(setDoc(lineup(viewer), payload));
  await assertFails(setDoc(lineup(db), { ...payload, email: "not shared" }));
  await assertFails(
    setDoc(lineup(db), { ...payload, displayNames: ["A", "B"] }),
  );
  await assertFails(
    setDoc(lineup(db), { ...payload, displayNames: [{ private: 1 }] }),
  );
  await events.postLineup(id, [other], round.updatedAt, null);
  const initial = await calendar.getLineup(id);
  expect(initial?.displayNames).toEqual(["Another Player"]);
  if (!initial) throw new Error("Expected a lineup");
  await assertFails(deleteDoc(lineup(viewer)));
  for (const user of [
    dbFor(player, false),
    dbFor("golf-revoked"),
    dbFor("foreign-coach"),
  ])
    await assertFails(getDocFromServer(lineup(user)));
  await assertFails(
    getDocFromServer(doc(viewer, "teams", team, "roster", other)),
  );
  await assertFails(
    getDocsFromServer(
      query(collection(viewer, "teams", team, "tournamentLineups"), limit(2)),
    ),
  );
  await expect(
    events.postLineup(id, [player], round.updatedAt, null),
  ).rejects.toMatchObject({ code: "conflict" });
  await events.postLineup(id, [], round.updatedAt, initial.updatedAt);
  expect(await calendar.getLineup(id)).toBeNull();
  await events.postLineup(id, [player], round.updatedAt, null);
  const updated = await calendar.getLineup(id);
  await events.confirmRoundEntries(
    coach,
    id,
    [player, other],
    round.updatedAt,
    updated?.updatedAt,
  );
  expect((await calendar.getLineup(id))?.displayNames).toEqual([
    "Another Player",
    "Sample Player",
  ]);
  await assertFails(
    getDocFromServer(doc(viewer, "teams", team, "eventRoundEntries", id)),
  );
  await assertFails(setDoc(lineup(db), payload));
  await assertFails(deleteDoc(lineup(db)));
});

function entriesPayload(expectedPlayerIds: unknown[]) {
  return {
    schemaVersion: 1,
    expectedPlayerIds,
    confirmedBy: coach,
    confirmedAt: serverTimestamp(),
    createdBy: coach,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

it("pairs official corrections with immutable audit records and preserves concurrent detail", async () => {
  const id = "corrected-slot";
  const { db, events, round } = await seedSlotRound(id);
  await events.confirmRoundEntries(coach, id, [player], round.updatedAt);
  await events.createOfficialSlot(coach, id, player);
  const repository = createOfficialRoundRepository(db, team, clock);
  const ownerDb = dbFor(player);
  const owner = createOfficialRoundRepository(ownerDb, team, clock);
  const roundId = officialRoundId(round.eventId, round.id, player);
  const slotRef = doc(db, "teams", team, "rounds", roundId);
  const auditRef = doc(slotRef, "corrections", "r-2");
  await repository.confirmResult(coach, roundId, {
    outcome: "completed",
    grossScore: 72,
  });
  const detail = {
    roundId,
    playerId: player,
    seasonId: round.seasonId,
    playedOn: round.playedOn,
    courseSnapshot: round.courseSnapshot,
    detail: scoreOnlyDetail(71),
    baseResultRevision: 1,
    baseDetailRevision: 0,
  };
  await owner.saveDetail(player, detail);
  const result = { outcome: "completed", grossScore: 76 } as const;
  const correctedResult = {
    ...result,
    confirmedAt: serverTimestamp(),
    confirmedBy: coach,
    source: "coach",
    externalKey: null,
  };
  const slotUpdate = {
    result: correctedResult,
    resultRevision: 2,
    lastCorrectionId: "r-2",
    resultUpdatedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const oldResult: unknown = (await getDocFromServer(slotRef)).get("result");
  const patchAudit = {
    schemaVersion: 1,
    roundId,
    resultRevision: 2,
    oldResult,
    newResult: correctedResult,
    oldSnapshot: null,
    newSnapshot: null,
    oldPlayedOn: round.playedOn,
    newPlayedOn: round.playedOn,
    reason: "Posted result corrected",
    correctedBy: coach,
    correctedAt: serverTimestamp(),
    createdBy: coach,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await assertFails(updateDoc(slotRef, slotUpdate));
  await assertFails(setDoc(auditRef, patchAudit));
  const forgedAudit = writeBatch(db);
  forgedAudit.update(slotRef, slotUpdate);
  forgedAudit.set(auditRef, { ...patchAudit, newPlayedOn: "2026-09-25" });
  await assertFails(forgedAudit.commit());

  for (const [actor, actorDb] of [
    [player, ownerDb],
    ["foreign-coach", dbFor("foreign-coach")],
  ] as const) {
    const actorSlot = doc(actorDb, "teams", team, "rounds", roundId);
    const actorResult = { ...correctedResult, confirmedBy: actor };
    const correctionBatch = writeBatch(actorDb);
    correctionBatch.update(actorSlot, { ...slotUpdate, result: actorResult });
    correctionBatch.set(doc(actorSlot, "corrections", "r-2"), {
      ...patchAudit,
      correctedBy: actor,
      createdBy: actor,
      newResult: actorResult,
    });
    await assertFails(correctionBatch.commit());
  }
  expect((await getDocFromServer(slotRef)).get("resultRevision")).toBe(1);
  expect((await getDocFromServer(auditRef)).exists()).toBe(false);

  const correction = {
    result,
    playedOn: round.playedOn,
    tee: null,
    reason: patchAudit.reason,
    baseResultRevision: 1,
  };
  const detailEdit = {
    ...detail,
    detail: { ...fixtureDetailed(), shortGame: fullShortGameCard },
    baseDetailRevision: 1,
  };
  await Promise.all([
    repository.correctResult(coach, roundId, correction),
    owner.saveDetail(player, detailEdit),
  ]);
  const after = (await owner.getAssignedRound(player, roundId))?.slot;
  expect(after).toMatchObject({
    result: { grossScore: 76 },
    resultRevision: 2,
    lastCorrectionId: "r-2",
    supplemental: {
      status: "matches",
      detailRevision: 2,
      detail: detailEdit.detail,
    },
  });
  await owner.saveDetail(player, detailEdit);
  expect((await owner.getAssignedRound(player, roundId))?.slot).toEqual(after);
  await expect(
    owner.saveDetail(player, {
      ...detailEdit,
      baseResultRevision: 2,
      detail: scoreOnlyDetail(76),
    }),
  ).rejects.toMatchObject({ code: "conflict" });
  const recorded = await repository.listCorrections(roundId, null);
  expect(recorded).toMatchObject({
    invalidCount: 0,
    records: [
      {
        id: "r-2",
        correctedBy: coach,
        reason: correction.reason,
        oldResult: { grossScore: 72 },
        newResult: { grossScore: 76 },
        oldSnapshot: null,
        newSnapshot: null,
        oldPlayedOn: round.playedOn,
        newPlayedOn: round.playedOn,
      },
    ],
  });
  expect(await repository.getCorrectionReceipt(roundId, 2)).toEqual({
    slot: after,
    correction: recorded.records[0],
  });
  await expect(
    repository.getCorrectionReceipt(roundId, 3),
  ).rejects.toMatchObject({
    code: "invalid-record",
  });
  await expect(owner.getCorrectionReceipt(roundId, 2)).rejects.toMatchObject({
    code: "permission-denied",
  });
  await repository.correctResult(coach, roundId, correction);
  expect(await repository.listCorrections(roundId, null)).toEqual(recorded);
  await expect(
    repository.correctResult(coach, roundId, {
      ...correction,
      reason: "Different stale change",
    }),
  ).rejects.toMatchObject({ code: "conflict" });
  await assertFails(updateDoc(auditRef, { reason: "Changed history" }));
  await assertFails(deleteDoc(auditRef));
  await assertFails(
    getDocFromServer(
      doc(ownerDb, "teams", team, "rounds", roundId, "corrections", "r-2"),
    ),
  );
  await expect(owner.listCorrections(roundId, null)).rejects.toMatchObject({
    code: "permission-denied",
  });

  const library = createCourseLibrary(db, team);
  const courseId = "correction-course";
  const teeId = "correction-tee";
  await library.saveCourse(
    coach,
    courseId,
    { name: "Correction Test Course", active: true },
    null,
  );
  await library.saveTee(
    coach,
    teeId,
    {
      courseId,
      label: "Alternate tees",
      ratingCategory: null,
      active: true,
      segments: { back9: fixtureSegment("back9") },
    },
    null,
  );
  await repository.correctResult(coach, roundId, {
    result,
    playedOn: "2026-09-23",
    reason: "Back nine on the next day",
    baseResultRevision: 2,
    tee: { courseId, teeId, teeVersion: 1, segmentKey: "back9" },
  });
  const changed = (await owner.getAssignedRound(player, roundId))?.slot;
  expect(changed).toMatchObject({
    playedOn: "2026-09-23",
    result: after?.result,
    resultRevision: 3,
    courseSnapshot: { teeId, segmentKey: "back9" },
    supplemental: { status: "invalid", detailRevision: 2 },
  });
  const amended = (await repository.listCorrections(roundId, null)).records[0];
  expect(await repository.getCorrectionReceipt(roundId, 3)).toEqual({
    slot: changed,
    correction: amended,
  });
  expect(await repository.getCorrectionReceipt(roundId, 2)).toEqual({
    slot: changed,
    correction: recorded.records[0],
  });
  expect(amended).toMatchObject({
    id: "r-3",
    oldPlayedOn: round.playedOn,
    newPlayedOn: "2026-09-23",
    oldSnapshot: { segmentKey: "full18" },
    newSnapshot: { segmentKey: "back9" },
  });
  expect(await events.getRound(id)).toMatchObject({
    playedOn: round.playedOn,
    courseSnapshot: round.courseSnapshot,
  });
  if (!changed) throw new Error("The corrected setup was unavailable.");
  await owner.saveDetail(player, {
    ...detail,
    detail: scoreOnlyDetail(76),
    baseResultRevision: 3,
    baseDetailRevision: 2,
    playedOn: changed.playedOn,
    courseSnapshot: changed.courseSnapshot,
  });
  expect(
    (await owner.getAssignedRound(player, roundId))?.slot.supplemental,
  ).toMatchObject({ status: "matches", detailRevision: 3 });
  const savedCourse = (await library.listCourses("all", null)).records.find(
    (course) => course.id === courseId,
  );
  if (!savedCourse || !environment)
    throw new Error("Correction fixtures were unavailable.");
  await library.saveCourse(
    coach,
    courseId,
    { name: savedCourse.name, active: false },
    savedCourse.updatedAt,
  );
  const testEnvironment = environment;
  async function archiveFixtureSeason(archived: boolean) {
    await testEnvironment.withSecurityRulesDisabled(async (context) => {
      const ref = doc(context.firestore(), "teams", team);
      const change = writeBatch(context.firestore());
      change.update(ref, {
        activeSeasonId: archived ? null : fixtureSeason,
        updatedAt: serverTimestamp(),
      });
      change.update(doc(ref, "seasons", fixtureSeason), {
        status: archived ? "archived" : "active",
        updatedAt: serverTimestamp(),
      });
      await change.commit();
    });
  }
  await archiveFixtureSeason(true);
  try {
    await repository.correctResult(coach, roundId, {
      result,
      playedOn: "2026-09-24",
      reason: "Date on the archived result sheet",
      baseResultRevision: 3,
      tee: null,
    });
    const archived = (await owner.getAssignedRound(player, roundId))?.slot;
    expect(archived).toMatchObject({
      playedOn: "2026-09-24",
      resultRevision: 4,
      courseSnapshot: changed.courseSnapshot,
    });
    await assertFails(
      updateDoc(doc(ownerDb, "teams", team, "rounds", roundId), {
        detail: scoreOnlyDetail(75),
        detailRevision: 4,
        detailUpdatedBy: player,
        detailUpdatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
    await expect(
      owner.saveDetail(player, {
        ...detail,
        detail: scoreOnlyDetail(75),
        baseResultRevision: 4,
        baseDetailRevision: 3,
        playedOn: "2026-09-24",
        courseSnapshot: changed.courseSnapshot,
      }),
    ).rejects.toMatchObject({ code: "ineligible" });
  } finally {
    await archiveFixtureSeason(false);
  }
});

it("locks setup atomically with an immutable, bounded coach-only entrant list", async () => {
  const id = "locked-entries";
  const { db, events, round } = await seedSlotRound(id);
  const entries = doc(db, "teams", team, "eventRoundEntries", id);
  const roundRef = doc(db, "teams", team, "eventRounds", id);
  const playerDb = dbFor(player);
  await assertFails(setDoc(entries, entriesPayload([player])));
  await assertFails(
    updateDoc(roundRef, {
      setupLockedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
  );

  for (const selection of [
    [player, player],
    [3],
    [`${player},${other}`],
    Array.from({ length: 61 }, (_, index) => `entrant-${index}`),
  ]) {
    const batch = writeBatch(db);
    batch.set(entries, entriesPayload(selection));
    batch.update(roundRef, {
      setupLockedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await assertFails(batch.commit());
  }
  await expect(
    events.confirmRoundEntries(
      coach,
      id,
      [player, "golf-revoked"],
      round.updatedAt,
    ),
  ).rejects.toMatchObject({ code: "ineligible" });
  await expect(
    events.confirmRoundEntries(coach, id, [player], round.updatedAt - 1),
  ).rejects.toMatchObject({ code: "conflict" });
  await expect(events.getRoundEntries(id)).resolves.toBeNull();
  await expect(events.getConfirmedRoundSetup(id)).rejects.toMatchObject({
    code: "invalid-record",
  });
  await events.confirmRoundEntries(coach, id, [other, player], round.updatedAt);
  await events.confirmRoundEntries(coach, id, [player, other], round.updatedAt);
  const confirmed = await events.getRoundEntries(id);
  const locked = await events.getRound(id);
  expect(confirmed?.expectedPlayerIds).toEqual([other, player].sort());
  expect(locked?.setupLockedAt).toEqual(confirmed?.confirmedAt);
  await expect(events.getConfirmedRoundSetup(id)).resolves.toEqual({
    round: locked,
    entries: confirmed,
  });
  await expect(
    createEventRepository(playerDb, team).getConfirmedRoundSetup(id),
  ).rejects.toMatchObject({ code: "permission-denied" });
  await expect(
    events.confirmRoundEntries(coach, id, [other], round.updatedAt),
  ).rejects.toMatchObject({ code: "conflict" });
  for (const reader of [
    playerDb,
    dbFor(coach, false),
    dbFor("golf-revoked"),
    dbFor("foreign-coach"),
  ]) {
    await assertFails(
      getDocFromServer(doc(reader, "teams", team, "eventRoundEntries", id)),
    );
  }
  await assertFails(
    updateDoc(entries, {
      expectedPlayerIds: [player],
      updatedAt: serverTimestamp(),
    }),
  );
  await assertFails(deleteDoc(entries));
  await assertFails(
    updateDoc(roundRef, { sequence: 2, updatedAt: serverTimestamp() }),
  );
  await assertFails(
    updateDoc(roundRef, { setupLockedAt: null, updatedAt: serverTimestamp() }),
  );

  const archive = await seedSlotRound("archived-entries", "golf-archive");
  await expect(
    archive.events.confirmRoundEntries(
      coach,
      archive.round.id,
      [player],
      archive.round.updatedAt,
    ),
  ).rejects.toMatchObject({ code: "ineligible" });
});

it("creates only canonical pending slots and reconciles partial batches", async () => {
  const id = "starting-slots";
  const { db, events, round } = await seedSlotRound(id);
  const playerDb = dbFor(player);
  const anotherDb = dbFor(other);
  const slot = (client: ReturnType<typeof dbFor>, uid: string) =>
    doc(
      client,
      "teams",
      team,
      "rounds",
      officialRoundId(round.eventId, id, uid),
    );
  const pending = (uid: string) => ({
    schemaVersion: 1,
    recordState: "active",
    playerId: uid,
    seasonId: fixtureSeason,
    kind: "qualifier",
    playedOn: round.playedOn,
    eventId: round.eventId,
    eventRoundId: id,
    eventSequence: round.sequence,
    groupAtPlay: null,
    courseSnapshot: round.courseSnapshot,
    result: {
      outcome: "pending",
      grossScore: null,
      source: "coach",
      confirmedAt: null,
      confirmedBy: null,
      externalKey: null,
    },
    resultRevision: 0,
    resultUpdatedAt: serverTimestamp(),
    lastCorrectionId: null,
    detail: { mode: "none" },
    detailRevision: 0,
    detailUpdatedAt: null,
    detailUpdatedBy: null,
    createdBy: coach,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await assertFails(setDoc(slot(db, player), pending(player)));
  await events.confirmRoundEntries(coach, id, [player, other], round.updatedAt);
  await assertFails(
    setDoc(slot(playerDb, player), { ...pending(player), createdBy: player }),
  );
  await assertFails(
    setDoc(slot(db, "golf-applicant"), pending("golf-applicant")),
  );
  await assertFails(
    setDoc(
      doc(db, "teams", team, "rounds", "o_forged_id_player"),
      pending(player),
    ),
  );
  await assertFails(
    setDoc(slot(db, player), { ...pending(player), eventSequence: 2 }),
  );
  await assertFails(
    setDoc(slot(db, player), {
      ...pending(player),
      courseSnapshot: { ...round.courseSnapshot, teeLabel: "Wrong tees" },
    }),
  );
  await assertFails(
    setDoc(slot(db, player), { ...pending(player), resultRevision: 1 }),
  );

  await events.createOfficialSlot(coach, id, player);
  const firstId = officialRoundId(round.eventId, id, player);
  const readFirst = await assertSucceeds(
    getDocFromServer(slot(playerDb, player)),
  );
  const firstCreatedAt: unknown = readFirst.get("createdAt");
  await assertFails(getDocFromServer(slot(anotherDb, player)));
  for (const reader of [
    dbFor(player, false),
    dbFor("golf-revoked"),
    dbFor("foreign-coach"),
  ]) {
    await assertFails(
      getDocFromServer(doc(reader, "teams", team, "rounds", firstId)),
    );
  }
  await assertFails(
    updateDoc(slot(playerDb, player), {
      detail: { mode: "none" },
      updatedAt: serverTimestamp(),
    }),
  );
  await assertFails(
    updateDoc(slot(db, player), {
      "result.outcome": "dns",
      updatedAt: serverTimestamp(),
    }),
  );
  await assertFails(deleteDoc(slot(db, player)));
  await assertFails(
    getDocsFromServer(
      query(
        collection(playerDb, "teams", team, "rounds"),
        where("kind", "==", "qualifier"),
        where("recordState", "==", "active"),
        limit(60),
      ),
    ),
  );
  const partial = await events.listOfficialSlots(round, "qualifier");
  expect(partial.invalidCount).toBe(0);
  expect(summarizeEventSlots([player, other], partial.records)).toMatchObject({
    missing: 1,
    pending: 1,
  });

  const closing = writeBatch(db);
  closing.set(slot(db, other), pending(other));
  closing.update(doc(db, "teams", team, "events", round.eventId), {
    status: "closed",
    updatedAt: serverTimestamp(),
  });
  await assertFails(closing.commit());
  await events.createOfficialSlot(coach, id, other);
  await events.createOfficialSlot(coach, id, player);
  expect(
    (await assertSucceeds(getDocFromServer(slot(db, player)))).get("createdAt"),
  ).toEqual(firstCreatedAt);
  const complete = await events.listOfficialSlots(round, "qualifier");
  expect(complete.records.map((record) => record.id).sort()).toEqual(
    [firstId, officialRoundId(round.eventId, id, other)].sort(),
  );
  expect(summarizeEventSlots([player, other], complete.records)).toMatchObject({
    missing: 0,
    pending: 2,
  });
});

afterAll(async () => {
  await Promise.all(apps.map(deleteApp));
  await environment?.cleanup();
});

it("creates and advances an 18-hole practice card within the Rules budget", async () => {
  const playerDb = dbFor(player);
  const owner = createPracticeRepository(playerDb, team, clock);
  const submitted = {
    ...fixtureSubmission(1),
    detail: { ...fixtureDetailed(), shortGame: fullShortGameCard },
  };
  await assertFails(
    getDocFromServer(doc(playerDb, "teams", team, "rounds", submitted.roundId)),
  );
  await owner.savePractice(player, submitted);
  await owner.savePractice(player, submitted);
  const original = await owner.getPractice(submitted.roundId);
  expect(original).toMatchObject({
    recordState: "active",
    resultRevision: 1,
    detailRevision: 1,
    detail: { shortGame: fullShortGameCard },
  });
  expect(
    original?.recordState === "active" ? original.result.grossScore : null,
  ).toBe(76);
  if (submitted.detail.mode !== "detailed" || !submitted.detail.holes.h01)
    throw new Error("Expected a full card.");
  const edit = {
    ...submitted,
    courseSnapshot: {
      ...submitted.courseSnapshot,
      courseName: "Cedar Bluff West",
    },
    baseResultRevision: 1,
    baseDetailRevision: 1,
    detail: {
      ...submitted.detail,
      holes: {
        ...submitted.detail.holes,
        h01: { ...submitted.detail.holes.h01, putts: 1 },
      },
    },
  };
  await owner.savePractice(player, edit);
  await owner.savePractice(player, edit);
  expect(await owner.getPractice(submitted.roundId)).toMatchObject({
    resultRevision: 2,
    detailRevision: 2,
  });
  await expect(
    owner.savePractice(player, { ...edit, detail: scoreOnlyDetail(79) }),
  ).rejects.toMatchObject({ code: "conflict" });

  const otherTab = createPracticeRepository(dbFor(player), team, clock);
  const contested = {
    ...edit,
    baseResultRevision: 2,
    baseDetailRevision: 2,
  };
  const changes = [
    { ...contested, detail: scoreOnlyDetail(73) },
    { ...contested, detail: scoreOnlyDetail(75) },
  ] as const;
  const attempts = await Promise.allSettled([
    owner.savePractice(player, changes[0]),
    otherTab.savePractice(player, changes[1]),
  ]);
  expect(attempts.filter(({ status }) => status === "fulfilled")).toHaveLength(
    1,
  );
  expect(attempts).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        status: "rejected",
        reason: expect.objectContaining({ code: "conflict" }),
      }),
    ]),
  );
  const accepted =
    changes[attempts.findIndex(({ status }) => status === "fulfilled")];
  if (!accepted) throw new Error("Expected one acknowledged practice edit.");
  await otherTab.savePractice(player, accepted);
  expect(await owner.getPractice(submitted.roundId)).toMatchObject({
    result: { grossScore: accepted.detail.reportedGross },
    resultRevision: 3,
    detailRevision: 3,
  });
});

it("restricts ownership, challenge writes, queries and terminal deletion", async () => {
  const playerDb = dbFor(player);
  const otherDb = dbFor(other);
  const coachDb = dbFor(coach);
  const owner = createPracticeRepository(playerDb, team, clock);
  const submitted = fixtureSubmission(2);
  await owner.savePractice(player, submitted);
  const reference = (db: typeof playerDb, id = submitted.roundId) =>
    doc(db, "teams", team, "rounds", id);
  await assertFails(getDocFromServer(reference(otherDb)));
  await assertFails(getDocFromServer(reference(dbFor("foreign-coach"))));
  await assertFails(getDocFromServer(reference(dbFor(player, false))));
  await assertFails(getDocFromServer(reference(dbFor("applicant"))));
  await assertFails(getDocFromServer(reference(dbFor("golf-revoked"))));
  await assertSucceeds(getDocFromServer(reference(coachDb)));

  const snapshot = await getDocFromServer(reference(playerDb));
  const data = snapshot.data();
  const first = {
    ...data,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    detailUpdatedAt: serverTimestamp(),
    resultUpdatedAt: serverTimestamp(),
  };
  await assertFails(
    setDoc(reference(playerDb, fixtureSubmission(3).roundId), {
      ...first,
      kind: "tournament",
    }),
  );
  await assertFails(
    setDoc(reference(playerDb, fixtureSubmission(4).roundId), {
      ...first,
      playerId: other,
    }),
  );
  await assertFails(
    setDoc(reference(playerDb, fixtureSubmission(5).roundId), {
      ...first,
      seasonId: "golf-archive",
      playedOn: "2025-09-22",
    }),
  );
  await assertFails(
    setDoc(reference(playerDb, fixtureSubmission(6).roundId), {
      ...first,
      detail: {
        mode: "quick",
        reportedGross: 77,
        counts:
          submitted.detail.mode === "quick" ? submitted.detail.counts : {},
      },
    }),
  );
  await assertFails(
    setDoc(reference(playerDb, fixtureSubmission(20).roundId), {
      ...first,
      playedOn: "2026-08-19",
    }),
  );
  await assertFails(
    setDoc(reference(playerDb, fixtureSubmission(21).roundId), {
      ...first,
      approvalState: "confirmed",
    }),
  );
  await assertFails(
    updateDoc(reference(coachDb), {
      "result.grossScore": 72,
      updatedAt: serverTimestamp(),
    }),
  );
  await assertFails(
    updateDoc(reference(playerDb), {
      "result.confirmedBy": player,
      updatedAt: serverTimestamp(),
    }),
  );
  await assertFails(deleteDoc(reference(playerDb)));
  await assertFails(
    getDocsFromServer(
      query(collection(playerDb, "teams", team, "rounds"), limit(25)),
    ),
  );
  await assertFails(
    getDocsFromServer(
      query(
        collection(otherDb, "teams", team, "rounds"),
        where("playerId", "==", player),
        limit(25),
      ),
    ),
  );
  expect(
    (await owner.listPractice(fixtureSeason, player, null)).records.some(
      (round) => round.id === submitted.roundId,
    ),
  ).toBe(true);
  expect(
    (
      await createPracticeRepository(coachDb, team, clock).listPractice(
        fixtureSeason,
        null,
        null,
      )
    ).records.length,
  ).toBeGreaterThan(0);
  await owner.removePractice(player, submitted.roundId, fixtureSeason, 1, 1);
  await owner.removePractice(player, submitted.roundId, fixtureSeason, 1, 1);
  expect(await owner.getPractice(submitted.roundId)).toMatchObject({
    recordState: "deleted",
  });
  await expect(owner.savePractice(player, submitted)).rejects.toMatchObject({
    code: "conflict",
  });
  expect(
    (await owner.listPractice(fixtureSeason, player, null)).records.some(
      (round) => round.id === submitted.roundId,
    ),
  ).toBe(false);
});

it("validates populated quick counts and quarantines inconsistent scorecard arithmetic", async () => {
  const playerDb = dbFor(player);
  const owner = createPracticeRepository(playerDb, team, clock);
  const submitted = fixtureSubmission(11);
  const validCounts = {
    ...emptyQuickCounts,
    firHits: 7,
    firOpportunities: 14,
    girHits: 8,
    girRecordedHoles: 18,
    putts: 30,
    puttingRecordedHoles: 18,
    threePuttHoles: 1,
    threePuttRecordedHoles: 18,
    scrambleSuccesses: 3,
    scrambleOpportunities: 10,
    penalties: 0,
    penaltyRecordedHoles: 18,
  };
  await owner.savePractice(player, {
    ...submitted,
    detail: {
      mode: "quick",
      reportedGross: 76,
      counts: validCounts,
      shortGame: fullShortGameCard,
    },
  });
  const ref = (number: number) =>
    doc(playerDb, "teams", team, "rounds", fixtureSubmission(number).roundId);
  const stored = (await getDocFromServer(ref(11))).data();
  const raw = {
    ...stored,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    detailUpdatedAt: serverTimestamp(),
    resultUpdatedAt: serverTimestamp(),
  };
  await assertFails(
    setDoc(ref(12), {
      ...raw,
      detail: {
        mode: "quick",
        reportedGross: 76,
        counts: { ...validCounts, extraField: true },
      },
    }),
  );
  await assertFails(
    setDoc(ref(13), {
      ...raw,
      detail: {
        mode: "quick",
        reportedGross: 76,
        counts: { ...validCounts, threePuttHoles: 19 },
      },
    }),
  );
  const detailed = fixtureDetailed();
  if (detailed.mode !== "detailed" || !detailed.holes.h01)
    throw new Error("Expected a full scorecard.");
  await assertFails(
    setDoc(ref(14), {
      ...raw,
      detail: {
        ...detailed,
        holes: {
          ...detailed.holes,
          h01: { ...detailed.holes.h01, unknownField: true },
        },
      },
    }),
  );
  const selection = {
    kind: "practice",
    length: 18,
    seasonId: fixtureSeason,
  } as const;
  const before = golfMetrics(
    (await owner.listPractice(fixtureSeason, player, null)).records,
    selection,
  );
  // The sum requires more expressions than Rules allow for a full card. Authorized writes still have a fixed field set.
  await assertSucceeds(
    setDoc(ref(15), {
      ...raw,
      detail: {
        ...detailed,
        holes: {
          ...detailed.holes,
          h01: {
            ...detailed.holes.h01,
            strokes: detailed.holes.h01.strokes + 2,
          },
        },
      },
    }),
  );
  const page = await owner.listPractice(fixtureSeason, player, null);
  expect(page.invalidCount).toBe(1);
  expect(page.records.map((round) => round.id)).not.toContain(ref(15).id);
  expect(golfMetrics(page.records, selection)).toEqual(before);
  await expect(owner.getPractice(ref(15).id)).rejects.toThrow(
    "Round values are inconsistent.",
  );
});

it("rejects unplayed holes and malformed or unauthorized short-game writes", async () => {
  const playerDb = dbFor(player);
  const owner = createPracticeRepository(playerDb, team, clock);
  const submitted = {
    ...fixtureSubmission(31, player, 40),
    courseSnapshot: fixtureSnapshot("back9"),
    detail: {
      ...scoreOnlyDetail(40),
      shortGame: { h10: recoveryObservation },
    },
  };
  await owner.savePractice(player, submitted);
  const roundRef = (db: ReturnType<typeof dbFor>) =>
    doc(db, "teams", team, "rounds", submitted.roundId);
  const update = (shortGame: unknown) => ({
    "detail.shortGame": shortGame,
    resultRevision: 2,
    detailRevision: 2,
    detailUpdatedAt: serverTimestamp(),
    resultUpdatedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  const encodeNine = (first: string) =>
    "[" + first + ",null,null,null,null,null,null,null,null]";
  const recorded = encodeNine("[false,0,3]");
  for (const shortGame of [
    encodeNine("[false,0,3],[true,2,1]"),
    encodeNine("[0,0,3]"),
    encodeNine("[false,0.5,3]"),
    encodeNine("[false,0,101]"),
    encodeNine('[false,0,3,"fictional"]'),
    encodeNine("[null,null,null]"),
    encodeNine("null"),
    recorded + recorded,
    { h10: recoveryObservation },
  ]) {
    await assertFails(updateDoc(roundRef(playerDb), update(shortGame)));
  }
  await assertFails(updateDoc(roundRef(dbFor(other)), update(recorded)));
  await assertFails(updateDoc(roundRef(dbFor(coach)), update(recorded)));
  await assertFails(
    updateDoc(roundRef(playerDb), {
      ...update(recorded),
      "courseSnapshot.length": 7,
    }),
  );
  await assertSucceeds(
    updateDoc(roundRef(playerDb), update(encodeNine("[false,0,4]"))),
  );
  expect(await owner.getPractice(submitted.roundId)).toMatchObject({
    detail: {
      shortGame: { h10: { ...recoveryObservation, strokesInside160: 4 } },
    },
  });
});

it("pages same-day rounds by stable ID and keeps an archived season read-only", async () => {
  const idOf = (number: number) =>
    fixtureSubmission(100 + number, other).roundId;
  const input = fixtureSubmission(10, other);
  const db = dbFor(other);
  const owner = createPracticeRepository(db, team, clock);
  await owner.savePractice(other, input);
  const raw = (
    await getDocFromServer(doc(db, "teams", team, "rounds", input.roundId))
  ).data();
  if (!environment || !raw)
    throw new Error("Round emulator fixture was not saved.");
  await environment.withSecurityRulesDisabled(async (context) => {
    const setupDb = context.firestore();
    const batch = writeBatch(setupDb);
    for (let index = 1; index <= 26; index += 1) {
      batch.set(doc(setupDb, "teams", team, "rounds", idOf(index)), raw);
    }
    batch.set(doc(setupDb, "teams", team, "rounds", idOf(27)), {
      ...raw,
      seasonId: "golf-archive",
      playedOn: "2025-09-20",
    });
    await batch.commit();
  });
  const first = await owner.listPractice(fixtureSeason, other, null);
  expect(first.records.map((round) => round.id)).toEqual(
    Array.from({ length: 25 }, (_, index) => idOf(26 - index)),
  );
  expect(first.nextCursor).toEqual({ playedOn: input.playedOn, id: idOf(2) });
  const last = await owner.listPractice(fixtureSeason, other, first.nextCursor);
  expect(last.records.map((round) => round.id)).toEqual([
    idOf(1),
    input.roundId,
  ]);
  expect(last.nextCursor).toBeNull();
  expect(
    (await owner.listPractice("golf-archive", other, null)).records.map(
      (round) => round.id,
    ),
  ).toEqual([idOf(27)]);
  await expect(
    owner.removePractice(other, idOf(27), "golf-archive", 1, 1),
  ).rejects.toMatchObject({ code: "ineligible" });
});

it("lets the coach manage course versions while rounds keep their played snapshot", async () => {
  const coachDb = dbFor(coach);
  const playerDb = dbFor(player);
  const library = createCourseLibrary(coachDb, team);
  const picker = createCourseLibrary(playerDb, team);
  const courseId = "cedar-course";
  const teeId = "cedar-blue";
  const courses = collection(coachDb, "teams", team, "courses");
  await assertFails(
    setDoc(doc(playerDb, "teams", team, "courses", courseId), {
      name: "Unauthorized",
      active: true,
    }),
  );
  await library.saveCourse(
    coach,
    courseId,
    { name: "Cedar Bluff", active: true },
    null,
  );
  const populatedNine = (key: "front9" | "back9") => ({
    ...fixtureSegment(key),
    courseRatingTenths: 365,
    slopeRating: 125,
  });
  const tee = {
    courseId,
    label: "Blue tees",
    ratingCategory: null,
    active: true,
    segments: {
      full18: fixtureSegment("full18"),
      front9: populatedNine("front9"),
      back9: populatedNine("back9"),
      alternateA: populatedNine("front9"),
      alternateB: populatedNine("back9"),
      alternateC: fixtureSegment("full18"),
    },
  };
  await library.saveTee(coach, teeId, tee, null);
  const pickedTee = (await picker.listTees(courseId, "active", null))
    .records[0];
  const pickedCourse = (await picker.listCourses("active", null)).records.find(
    (course) => course.id === courseId,
  );
  if (!pickedTee || !pickedCourse)
    throw new Error("Course templates were not saved.");
  expect(pickedTee.version).toBe(1);
  const owner = createPracticeRepository(playerDb, team, clock);
  const submitted = {
    ...fixtureSubmission(7),
    courseSnapshot: copyCourseSnapshot(pickedCourse, pickedTee, "full18"),
  };
  await owner.savePractice(player, submitted);
  await library.saveTee(
    coach,
    teeId,
    { ...tee, label: "Updated Blue tees" },
    1,
  );
  expect(
    (await library.listTees(courseId, "all", null)).records[0]?.version,
  ).toBe(2);
  expect(await owner.getPractice(submitted.roundId)).toMatchObject({
    courseSnapshot: { teeLabel: "Blue tees", teeVersion: 1 },
  });
  const saved = (await library.listCourses("all", null)).records.find(
    (course) => course.id === courseId,
  );
  if (!saved) throw new Error("Course fixture was not saved.");
  await library.saveCourse(
    coach,
    courseId,
    { name: saved.name, active: false },
    saved.updatedAt,
  );
  expect(
    (await picker.listCourses("active", null)).records.some(
      (course) => course.id === courseId,
    ),
  ).toBe(false);
  await assertFails(
    getDocFromServer(doc(playerDb, "teams", team, "tees", teeId)),
  );
  await assertFails(deleteDoc(doc(courses, courseId)));
});

it("limits event writes and lists to verified coaches while exposing exact safe metadata to active members", async () => {
  const db = dbFor(coach);
  const playerDb = dbFor(player);
  const events = createEventRepository(db, team);
  const input = { name: "Fall Invitational", type: "tournament" } as const;
  const id = "fall-invitational";
  const event = (client: typeof db) => doc(client, "teams", team, "events", id);
  const raw = {
    ...input,
    seasonId: fixtureSeason,
    status: "open",
    format: "individualStrokePlay",
    schemaVersion: 1,
    createdBy: player,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await assertFails(setDoc(event(playerDb), raw));
  await events.saveEvent(coach, id, fixtureSeason, input, null);
  const opened = await events.getEvent(id);
  if (!opened) throw new Error("Event fixture missing.");
  await assertSucceeds(getDocFromServer(event(playerDb)));
  await assertFails(getDocFromServer(event(dbFor(player, false))));
  await assertFails(getDocFromServer(event(dbFor("golf-applicant"))));
  await assertFails(getDocFromServer(event(dbFor("golf-revoked"))));
  await assertFails(getDocFromServer(event(dbFor("foreign-coach"))));
  await assertFails(
    getDocsFromServer(
      query(collection(playerDb, "teams", team, "events"), limit(10)),
    ),
  );
  await assertFails(getDocsFromServer(collection(db, "teams", team, "events")));
  await assertFails(
    updateDoc(event(db), {
      expectedPlayerIds: [player],
      updatedAt: serverTimestamp(),
    }),
  );
  await assertFails(
    updateDoc(event(db), { type: "qualifier", updatedAt: serverTimestamp() }),
  );
  await assertFails(
    setDoc(doc(db, "teams", team, "events", "archived-event"), {
      ...raw,
      seasonId: "golf-archive",
      createdBy: coach,
    }),
  );
  await assertFails(deleteDoc(event(db)));

  await events.saveEvent(
    coach,
    id,
    fixtureSeason,
    { ...input, name: "Clay Ridge Invitational" },
    opened.updatedAt,
  );
  await expect(
    events.saveEvent(
      coach,
      id,
      fixtureSeason,
      { ...input, name: "Old edit" },
      opened.updatedAt,
    ),
  ).rejects.toMatchObject({ code: "conflict" });
  const renamed = await events.getEvent(id);
  if (!renamed) throw new Error("Renamed event fixture missing.");
  await events.setStatus({ kind: "event", id }, "closed", renamed.updatedAt);
  await assertFails(
    updateDoc(event(db), { name: "Closed edit", updatedAt: serverTimestamp() }),
  );
  await assertFails(
    updateDoc(event(db), { status: "cancelled", updatedAt: serverTimestamp() }),
  );
  const closed = await events.getEvent(id);
  if (!closed) throw new Error("Closed event fixture missing.");
  await events.setStatus({ kind: "event", id }, "open", closed.updatedAt);
  expect((await events.listEvents(fixtureSeason, null)).records).toContainEqual(
    expect.objectContaining({
      id,
      name: "Clay Ridge Invitational",
      status: "open",
    }),
  );
});

it("orders same-day event rounds and checks exact tee versions and snapshots", async () => {
  const db = dbFor(coach);
  const playerDb = dbFor(player);
  const events = createEventRepository(db, team);
  const courses = createCourseLibrary(db, team);
  const parentId = "two-round-qualifier";
  const courseId = "cypress-links";
  const teeId = "cypress-blue";
  const tee = {
    courseId,
    label: "Blue tees",
    ratingCategory: "Sample category",
    active: true,
    segments: {
      full18: fixtureSegment("full18"),
      back9: fixtureSegment("back9"),
    },
  };
  const setup = {
    sequence: 1,
    playedOn: fixtureDate,
    tee: { courseId, teeId, segmentKey: "full18", teeVersion: 1 },
  };
  await courses.saveCourse(
    coach,
    courseId,
    { name: "Cypress Links", active: true },
    null,
  );
  await courses.saveTee(coach, teeId, tee, null);
  await events.saveEvent(
    coach,
    parentId,
    fixtureSeason,
    { name: "Two-round Qualifier", type: "qualifier" },
    null,
  );
  await events.saveRound(
    coach,
    "second-round",
    parentId,
    { ...setup, sequence: 2, tee: { ...setup.tee, segmentKey: "back9" } },
    null,
  );
  await events.saveRound(coach, "first-round", parentId, setup, null);

  const page = await events.listRounds(parentId, null);
  expect(page.invalidCount).toBe(0);
  expect(
    page.records.map((round) => [round.id, round.sequence, round.playedOn]),
  ).toEqual([
    ["first-round", 1, fixtureDate],
    ["second-round", 2, fixtureDate],
  ]);
  expect(page.records[1]?.courseSnapshot.holeNumbers[0]).toBe(10);
  const first = page.records[0];
  if (!first) throw new Error("Event round fixture missing.");
  const current = doc(db, "teams", team, "eventRounds", first.id);
  await assertSucceeds(
    getDocFromServer(doc(playerDb, "teams", team, "eventRounds", first.id)),
  );
  await assertFails(
    updateDoc(doc(playerDb, "teams", team, "eventRounds", first.id), {
      sequence: 3,
      updatedAt: serverTimestamp(),
    }),
  );
  await assertFails(
    updateDoc(current, {
      eventId: "fall-invitational",
      updatedAt: serverTimestamp(),
    }),
  );
  await assertFails(
    updateDoc(current, {
      playedOn: "2027-01-01",
      updatedAt: serverTimestamp(),
    }),
  );
  await assertFails(
    updateDoc(current, {
      setupLockedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
  );
  await assertFails(
    updateDoc(current, {
      playedOn: "2026-09-31",
      updatedAt: serverTimestamp(),
    }),
  );
  await assertFails(
    updateDoc(current, {
      "courseSnapshot.slopeRating": 155,
      updatedAt: serverTimestamp(),
    }),
  );
  await assertFails(
    updateDoc(current, {
      "courseSnapshot.teeLabel": "Incorrect tee",
      updatedAt: serverTimestamp(),
    }),
  );
  await assertFails(deleteDoc(current));

  await courses.saveTee(coach, teeId, { ...tee, label: "Renamed tees" }, 1);
  await expect(
    events.saveRound(coach, "stale-tee", parentId, setup, null),
  ).rejects.toMatchObject({ code: "conflict" });
  await events.saveRound(
    coach,
    first.id,
    parentId,
    { ...setup, playedOn: "2026-09-23", tee: null },
    first.updatedAt,
  );
  const updated = (await events.listRounds(parentId, null)).records[0];
  expect(updated).toMatchObject({
    playedOn: "2026-09-23",
    courseSnapshot: { teeLabel: "Blue tees", teeVersion: 1 },
  });
  if (!updated) throw new Error("Updated event round fixture missing.");
  await events.setStatus(
    { kind: "round", id: updated.id },
    "cancelled",
    updated.updatedAt,
  );
  await assertFails(
    updateDoc(current, { sequence: 4, updatedAt: serverTimestamp() }),
  );

  const batch = writeBatch(db);
  batch.update(doc(db, "teams", team, "events", parentId), {
    status: "closed",
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, "teams", team, "eventRounds", "during-close"), {
    schemaVersion: 1,
    createdBy: coach,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    eventId: parentId,
    seasonId: fixtureSeason,
    sequence: 3,
    playedOn: fixtureDate,
    status: "open",
    setupLockedAt: null,
    courseSnapshot: {
      ...fixtureSnapshot(),
      courseId,
      courseName: "Cypress Links",
      teeId,
      teeLabel: "Renamed tees",
      teeVersion: 2,
    },
  });
  await assertFails(batch.commit());
  expect((await events.getEvent(parentId))?.status).toBe("open");

  const savedRound = (await getDocFromServer(current)).data();
  if (!environment || !savedRound) throw new Error("Schedule fixture missing.");
  const sameDay = Array.from(
    { length: 26 },
    (_, index) => "schedule-" + String(index).padStart(2, "0"),
  );
  await environment.withSecurityRulesDisabled(async (context) => {
    const adminDb = context.firestore();
    const rounds = collection(adminDb, "teams", team, "eventRounds");
    const dates = writeBatch(adminDb);
    for (const id of sameDay) {
      dates.set(doc(rounds, id), {
        ...savedRound,
        status: "open",
        playedOn: "2026-11-25",
      });
    }
    dates.set(doc(rounds, "schedule-next"), {
      ...savedRound,
      status: "open",
      playedOn: "2026-11-27",
    });
    dates.set(doc(rounds, "schedule-past"), {
      ...savedRound,
      status: "open",
      playedOn: "2026-11-24",
    });
    dates.set(doc(rounds, "schedule-unreadable"), {
      ...savedRound,
      sequence: 0,
      playedOn: "2026-11-26",
    });
    await dates.commit();
  });
  const from = "2026-11-25";
  const through = "2026-11-27";
  const scheduled = await events.listScheduledRounds(from, through, null);
  expect(scheduled.records.map(({ id }) => id)).toEqual(sameDay.slice(0, 25));
  expect(scheduled.nextCursor).toEqual({ playedOn: from, id: "schedule-24" });
  const remaining = await events.listScheduledRounds(
    from,
    through,
    scheduled.nextCursor,
  );
  expect(remaining.records.map(({ id }) => id)).toEqual([
    "schedule-25",
    "schedule-next",
  ]);
  expect(remaining.invalidCount).toBe(1);
  expect(remaining.nextCursor).toBeNull();
  await assertFails(
    createEventRepository(playerDb, team).listScheduledRounds(
      from,
      through,
      null,
    ),
  );
  await assertFails(
    createEventRepository(dbFor(coach, false), team).listScheduledRounds(
      from,
      through,
      null,
    ),
  );
});
