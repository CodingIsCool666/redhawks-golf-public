import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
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
import type { Firestore } from "firebase/firestore";
import { afterAll, beforeAll, expect, it } from "vitest";
import { publishDrillAssignment } from "../../src/application/golf/assignments";
import { assignmentMemberId } from "../../src/domain/golf/drillAssignment";
import { createDrillAssignments } from "../../src/infrastructure/firebase/drillAssignments";
import { createDrillLibrary } from "../../src/infrastructure/firebase/drillLibrary";
import { createDrillResults } from "../../src/infrastructure/firebase/drillResults";

const largeTeam = "assignment-full-roster";
const retryTeam = "assignment-recovery";
const resultTeam = "drill-result-workflow";
const coach = "assignment-coach";
const players = Array.from(
  { length: 60 },
  (_, index) => `assignment-player-${index + 1}`,
);
const player = players[0]!;
const teammate = players[1]!;
const terms = {
  seasonId: "fictional-fall",
  drillId: "putting-circle",
  versionId: "putting-circle-original",
  title: "Putting circle",
  requiredSessions: 3,
  targetSuccesses: 7,
  targetStrokes: null,
  startsOn: "2026-11-01",
  dueOn: "2026-11-15",
};
const protocol = {
  title: terms.title,
  category: "putting",
  setup: "Mark a spot three feet from the hole.",
  instructions: "Putt ten balls. Count each make.",
  measurementType: "successCount",
  attemptsRequired: 10,
  targetSuccesses: 8,
  targetStrokes: null,
  estimatedMinutes: 10,
} as const;

let env: RulesTestEnvironment;
const apps: FirebaseApp[] = [];
function database(uid: string, verified = true) {
  if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080")
    throw new Error("Run through test:rules.");
  const app = initializeApp(
    { projectId: "demo-redhawks-golf" },
    "assignment-rules-" + apps.length,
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
  env = await initializeTestEnvironment({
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
  await env.withSecurityRulesDisabled(async (context) => {
    const batch = writeBatch(context.firestore());
    const audit = {
      schemaVersion: 1,
      createdBy: coach,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    for (const teamId of [largeTeam, retryTeam, resultTeam]) {
      const team = doc(context.firestore(), "teams", teamId);
      batch.set(team, {
        ...audit,
        name: "Fictional Assignment Team",
        timezone: "America/Chicago",
        activeSeasonId: terms.seasonId,
        activePolicyId: null,
        rankingVisibility: "coachOnly",
      });
      batch.set(doc(team, "seasons", terms.seasonId), {
        ...audit,
        name: "Fictional fall",
        startsOn: "2026-09-01",
        endsOn: "2026-12-31",
        status: "active",
      });
      for (const uid of [
        coach,
        ...players.slice(0, teamId === largeTeam ? 60 : 4),
      ]) {
        batch.set(doc(team, "members", uid), {
          ...audit,
          uid,
          role: uid === coach ? "coach" : "player",
          status: "active",
          group: "unassigned",
          approvedBy: coach,
          joinedAt: serverTimestamp(),
          revokedAt: null,
          revokedBy: null,
        });
      }
      batch.set(doc(team, "drills", terms.drillId), {
        ...audit,
        title: terms.title,
        category: protocol.category,
        active: true,
        currentVersionId: terms.versionId,
      });
      batch.set(doc(team, "drillVersions", terms.versionId), {
        ...protocol,
        schemaVersion: 1,
        drillId: terms.drillId,
        versionNumber: 1,
        createdAt: serverTimestamp(),
        createdBy: coach,
      });
    }
    await batch.commit();
  });
});

afterAll(async () => {
  await Promise.all(apps.map(deleteApp));
  await env?.cleanup();
});

function refs(db: Firestore, teamId: string, id: string) {
  const team = doc(db, "teams", teamId);
  return {
    assignment: doc(team, "assignments", id),
    team,
    links: collection(team, "assignmentMembers"),
    link: (uid: string) =>
      doc(team, "assignmentMembers", assignmentMemberId(id, uid)),
    prep: doc(team, "practiceAssignmentState", "preparation"),
    release: doc(team, "practiceAssignmentState", "release"),
    version: doc(team, "drillVersions", terms.versionId),
  };
}

async function directRelease(
  db: Firestore,
  teamId: string,
  id: string,
  releasedAs: number,
  overrides: { amendProtocol?: boolean; archiveDrill?: boolean } = {},
) {
  const paths = refs(db, teamId, id);
  const original = (await getDocFromServer(paths.version)).data();
  const batch = writeBatch(db);
  batch.set(paths.assignment, {
    ...terms,
    releaseNumber: releasedAs,
    schemaVersion: 1,
    status: "active",
    protocol: overrides.amendProtocol
      ? { ...original, instructions: "Changed in publication." }
      : original,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: coach,
  });
  batch.set(paths.release, {
    schemaVersion: 1,
    releaseNumber: releasedAs,
    releasedAt: serverTimestamp(),
  });
  batch.delete(paths.prep);
  if (overrides.archiveDrill)
    batch.update(doc(paths.team, "drills", terms.drillId), {
      active: false,
      updatedAt: serverTimestamp(),
    });
  return batch.commit();
}

it("prepares 60 players privately and publishes an immutable protocol and exactly one link per player", async () => {
  const coachDb = database(coach);
  const playerDb = database(player);
  const repo = createDrillAssignments(coachDb, largeTeam);
  const own = createDrillAssignments(playerDb, largeTeam);
  const id = randomUUID();
  const paths = refs(playerDb, largeTeam, id);
  const admin = refs(coachDb, largeTeam, id);
  const input = { uid: coach, id, terms, playerIds: players };
  await repo.beginPreparation(input);
  await expect(repo.advancePreparation(coach, id)).resolves.toEqual({
    status: "preparing",
    ready: 3,
    total: 60,
  });
  await assertFails(getDocFromServer(paths.prep));
  await assertFails(getDocFromServer(paths.link(player)));
  await assertFails(getDocFromServer(paths.assignment));
  await assertFails(
    getDocsFromServer(
      query(
        paths.links,
        where("playerId", "==", player),
        where("releaseNumber", "<=", 1),
        limit(25),
      ),
    ),
  );
  expect(
    (await own.listPlayerLinks(player, terms.seasonId, null)).records,
  ).toEqual([]);
  await assertFails(directRelease(coachDb, largeTeam, id, 1));
  await assertFails(
    updateDoc(admin.prep, { cursor: 60, updatedAt: serverTimestamp() }),
  );

  const resumed = createDrillAssignments(database(coach), largeTeam);
  let prepared = 3;
  while (prepared < 60) {
    const step = await resumed.advancePreparation(coach, id);
    expect(step).toEqual({
      status: "preparing",
      ready: prepared + 3,
      total: 60,
    });
    prepared += 3;
  }
  await assertFails(
    directRelease(coachDb, largeTeam, id, 1, { amendProtocol: true }),
  );
  await assertFails(
    directRelease(coachDb, largeTeam, id, 1, { archiveDrill: true }),
  );
  const published = await publishDrillAssignment(
    resumed,
    coach,
    id,
    () => undefined,
  );
  expect(published).toMatchObject({
    id,
    status: "active",
    releaseNumber: 1,
    protocol,
  });
  expect(await repo.getPreparation()).toBeNull();
  await expect(repo.beginPreparation(input)).resolves.toBeUndefined();
  await expect(
    repo.beginPreparation({ ...input, playerIds: [player] }),
  ).rejects.toThrow("different roster");
  expect((await repo.listMembers(id)).records).toHaveLength(60);
  expect((await repo.listAssignments(terms.seasonId, null)).records).toEqual([
    published,
  ]);
  expect(
    (await own.listPlayerLinks(player, terms.seasonId, null)).records,
  ).toMatchObject([{ assignmentId: id, playerId: player }]);
  expect(await own.getAssignment(id)).toEqual(published);

  await assertFails(
    getDocsFromServer(
      query(paths.links, where("playerId", "==", player), limit(25)),
    ),
  );
  await assertFails(
    getDocsFromServer(
      query(paths.links, where("releaseNumber", "<=", 1), limit(25)),
    ),
  );
  await assertFails(getDocFromServer(paths.link(teammate)));
  await assertFails(
    getDocsFromServer(query(collection(paths.team, "assignments"), limit(25))),
  );
  await assertFails(
    getDocFromServer(refs(database(player, false), largeTeam, id).assignment),
  );
  await assertFails(
    getDocFromServer(
      refs(database("unrelated-player"), largeTeam, id).assignment,
    ),
  );
  await assertFails(updateDoc(paths.link(player), { status: "cancelled" }));
  await assertFails(
    updateDoc(paths.assignment, {
      status: "closed",
      updatedAt: serverTimestamp(),
    }),
  );
  await assertFails(deleteDoc(admin.link(player)));
  await assertFails(
    updateDoc(admin.assignment, {
      targetSuccesses: 10,
      updatedAt: serverTimestamp(),
    }),
  );

  const library = createDrillLibrary(coachDb, largeTeam);
  await library.saveVersion({
    uid: coach,
    drillId: terms.drillId,
    versionId: "putting-circle-revised",
    expectedVersionId: terms.versionId,
    protocol: { ...protocol, instructions: "Putt from four feet." },
  });
  await assertFails(getDocFromServer(paths.version));
  await library.archiveDrill(terms.drillId, "putting-circle-revised");
  expect((await own.getAssignment(id))?.protocol).toEqual(published.protocol);
  await repo.cancelMember(id, player);
  await repo.cancelMember(id, player);
  expect(
    (await own.listPlayerLinks(player, terms.seasonId, null)).records[0]
      ?.status,
  ).toBe("cancelled");
  await repo.setAssignmentStatus(id, "closed");
  await expect(repo.setAssignmentStatus(id, "cancelled")).rejects.toThrow(
    "changed",
  );
  expect(await own.getAssignment(id)).toMatchObject({
    status: "closed",
    protocol: published.protocol,
  });
}, 45_000);

it("discards an invalidated preparation before reusing its release number", async () => {
  const coachDb = database(coach);
  const repo = createDrillAssignments(coachDb, retryTeam);
  const own = createDrillAssignments(database(player), retryTeam);
  const id = randomUUID();
  await expect(
    repo.beginPreparation({
      uid: coach,
      id,
      terms: { ...terms, targetSuccesses: 11 },
      playerIds: [player],
    }),
  ).rejects.toThrow("scoring method");
  const input = { uid: coach, id, terms, playerIds: players.slice(0, 4) };
  await repo.beginPreparation(input);
  await repo.advancePreparation(coach, id);
  await repo.advancePreparation(coach, id);
  await env.withSecurityRulesDisabled(async (context) => {
    const team = doc(context.firestore(), "teams", retryTeam);
    const batch = writeBatch(context.firestore());
    batch.update(doc(team, "members", teammate), {
      status: "revoked",
      updatedAt: serverTimestamp(),
      revokedAt: serverTimestamp(),
      revokedBy: coach,
    });
    batch.update(team, { updatedAt: serverTimestamp() });
    await batch.commit();
  });
  await expect(repo.advancePreparation(coach, id)).rejects.toThrow(
    "Team access or settings changed",
  );
  await assertFails(directRelease(coachDb, retryTeam, id, 1));
  await expect(
    repo.beginPreparation({ ...input, id: randomUUID() }),
  ).rejects.toThrow("already being prepared");
  await repo.discardPreparation(id);
  await repo.discardPreparation(id);
  expect(await repo.getPreparation()).toBeNull();
  expect((await repo.listMembers(id)).records).toEqual([]);
  const retryId = randomUUID();
  await repo.beginPreparation({
    ...input,
    id: retryId,
    playerIds: [players[2]!],
  });
  const saved = await publishDrillAssignment(
    repo,
    coach,
    retryId,
    () => undefined,
  );
  expect(saved.releaseNumber).toBe(1);
  expect(
    (await own.listPlayerLinks(player, terms.seasonId, null)).records,
  ).toEqual([]);
  await assertFails(own.getAssignment(retryId));
  await assertFails(
    getDocFromServer(refs(database(teammate), retryTeam, retryId).release),
  );
  await expect(repo.discardPreparation(retryId)).rejects.toThrow(
    "already published",
  );
  await assertFails(
    setDoc(refs(coachDb, retryTeam, retryId).release, {
      schemaVersion: 1,
      releaseNumber: 2,
      releasedAt: serverTimestamp(),
    }),
  );
  await assertSucceeds(repo.setAssignmentStatus(retryId, "cancelled"));

  const switchId = randomUUID();
  await repo.beginPreparation({
    ...input,
    id: switchId,
    playerIds: [players[2]!],
  });
  await repo.advancePreparation(coach, switchId);
  await env.withSecurityRulesDisabled((context) =>
    updateDoc(doc(context.firestore(), "teams", retryTeam), {
      activeSeasonId: null,
      updatedAt: serverTimestamp(),
    }),
  );
  await expect(repo.advancePreparation(coach, switchId)).rejects.toThrow(
    "active season changed",
  );
  await assertFails(directRelease(coachDb, retryTeam, switchId, 2));
  await repo.discardPreparation(switchId);
});

it("keeps drill sessions owner-only and measures them against the exact permitted version", async () => {
  const coachDb = database(coach);
  const playerDb = database(player);
  const peerDb = database(teammate);
  const assignmentRepo = createDrillAssignments(coachDb, resultTeam);
  const library = createDrillLibrary(coachDb, resultTeam);
  const now = () => new Date("2026-12-01T18:00:00Z");
  const results = createDrillResults(playerDb, resultTeam, now);
  const assignmentId = randomUUID();
  const activeSource = {
    drillId: terms.drillId,
    seasonId: terms.seasonId,
    versionId: terms.versionId,
    assignmentId: null,
  };
  const assigned = { ...activeSource, assignmentId };
  const input = {
    performedOn: "2026-11-10",
    score: 0,
    notes: "Changed my setup.",
  };
  const voluntaryId = randomUUID();
  const sessionRef = (db: Firestore, id: string) =>
    doc(db, "teams", resultTeam, "drillResults", id);
  const raw = {
    ...activeSource,
    schemaVersion: 1,
    recordState: "active",
    playerId: player,
    createdBy: player,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    drillTitle: terms.title,
    revision: 1,
    performedOn: input.performedOn,
    notes: null,
    measurementType: "successCount",
    attempts: 10,
    successes: 0,
    strokes: null,
  };
  await assertFails(
    setDoc(sessionRef(coachDb, randomUUID()), {
      ...raw,
      playerId: coach,
      createdBy: coach,
    }),
  );
  await assertFails(
    setDoc(sessionRef(playerDb, randomUUID()), { ...raw, attempts: 9 }),
  );
  await assertFails(
    setDoc(sessionRef(playerDb, randomUUID()), { ...raw, successes: 11 }),
  );
  await assertFails(
    setDoc(sessionRef(playerDb, randomUUID()), { ...raw, assignmentId }),
  );
  await assertFails(
    setDoc(sessionRef(playerDb, randomUUID()), {
      ...raw,
      performedOn: "2026-11-31",
    }),
  );
  await assertFails(
    setDoc(sessionRef(playerDb, randomUUID()), {
      ...raw,
      drillTitle: "Unrelated drill",
    }),
  );

  const original = await results.saveResult(
    player,
    voluntaryId,
    activeSource,
    input,
    null,
  );
  expect(original).toMatchObject({
    attempts: 10,
    successes: 0,
    strokes: null,
    revision: 1,
  });
  expect(
    await results.saveResult(player, voluntaryId, activeSource, input, null),
  ).toEqual(original);
  await assertFails(getDocFromServer(sessionRef(peerDb, voluntaryId)));
  await assertFails(
    getDocsFromServer(
      query(collection(peerDb, "teams", resultTeam, "drillResults"), limit(25)),
    ),
  );
  await assertSucceeds(getDocFromServer(sessionRef(coachDb, voluntaryId)));
  await assertFails(
    updateDoc(sessionRef(coachDb, voluntaryId), {
      successes: 7,
      revision: 2,
      updatedAt: serverTimestamp(),
    }),
  );
  await assertFails(deleteDoc(sessionRef(playerDb, voluntaryId)));

  await assignmentRepo.beginPreparation({
    uid: coach,
    id: assignmentId,
    terms,
    playerIds: [player],
  });
  await publishDrillAssignment(
    assignmentRepo,
    coach,
    assignmentId,
    () => undefined,
  );
  const newVersion = "putting-circle-new-version";
  await library.saveVersion({
    uid: coach,
    drillId: terms.drillId,
    versionId: newVersion,
    expectedVersionId: terms.versionId,
    protocol: {
      ...protocol,
      attemptsRequired: 12,
      title: "Revised putting circle",
    },
  });
  await assertFails(
    getDocFromServer(refs(playerDb, resultTeam, assignmentId).version),
  );
  await assertFails(setDoc(sessionRef(playerDb, randomUUID()), raw));
  await assertFails(
    setDoc(sessionRef(peerDb, randomUUID()), {
      ...raw,
      assignmentId,
      playerId: teammate,
      createdBy: teammate,
    }),
  );
  await assertFails(
    setDoc(sessionRef(playerDb, randomUUID()), {
      ...raw,
      assignmentId,
      versionId: newVersion,
      attempts: 12,
      drillTitle: "Revised putting circle",
    }),
  );
  await assertFails(
    setDoc(sessionRef(playerDb, randomUUID()), {
      ...raw,
      assignmentId,
      performedOn: "2026-10-31",
    }),
  );

  const assignedInput = { ...input, performedOn: "2026-11-20", score: 6 };
  const assignedResult = await results.saveResult(
    player,
    randomUUID(),
    assigned,
    assignedInput,
    null,
  );
  expect(assignedResult).toMatchObject({
    drillTitle: terms.title,
    attempts: 10,
    successes: 6,
    assignmentId,
  });
  expect(
    (await results.listPlayerResults(player, terms.seasonId, null)).records.map(
      (record) => record.id,
    ),
  ).toEqual([assignedResult.id, voluntaryId]);
  const playerProgress = { playerId: player, versionId: terms.versionId };
  const loaded = await results.readProgress(terms.seasonId, playerProgress);
  expect(loaded).toMatchObject({ invalidCount: 0, truncated: false });
  expect(loaded.records).toHaveLength(2);
  expect(loaded.records).toEqual(
    expect.arrayContaining([assignedResult, original]),
  );
  const coachResults = createDrillResults(coachDb, resultTeam);
  const coachProgress = await coachResults.readProgress(terms.seasonId, {
    assignmentId,
  });
  expect(coachProgress.records).toEqual([assignedResult]);
  const peerResults = createDrillResults(peerDb, resultTeam);
  expect(
    (await coachResults.listPlayerResults(player, terms.seasonId, null))
      .records,
  ).toEqual([assignedResult, original]);
  await assertFails(
    peerResults.listPlayerResults(player, terms.seasonId, null),
  );
  await assertFails(peerResults.readProgress(terms.seasonId, playerProgress));
  await assertFails(peerResults.readProgress(terms.seasonId, { assignmentId }));
  await assertFails(results.readProgress(terms.seasonId, { assignmentId }));
  await expect(
    results.hasSameDaySession(
      player,
      assigned,
      assignedInput.performedOn,
      randomUUID(),
    ),
  ).resolves.toBe(true);
  await expect(
    results.hasSameDaySession(
      player,
      assigned,
      assignedInput.performedOn,
      assignedResult.id,
    ),
  ).resolves.toBe(false);
  await assertFails(
    peerResults.hasSameDaySession(
      player,
      assigned,
      assignedInput.performedOn,
      randomUUID(),
    ),
  );
  const updated = await results.saveResult(
    player,
    voluntaryId,
    activeSource,
    { ...input, score: 5 },
    1,
  );
  expect(updated).toMatchObject({
    successes: 5,
    revision: 2,
    drillTitle: terms.title,
  });
  await expect(
    results.saveResult(
      player,
      voluntaryId,
      activeSource,
      { ...input, score: 8 },
      1,
    ),
  ).rejects.toThrow("changed");
  await results.removeResult(player, voluntaryId, 2);
  await results.removeResult(player, voluntaryId, 2);
  const removed = await results.getResult(voluntaryId);
  expect(removed).toMatchObject({ recordState: "deleted", revision: 3 });
  expect(removed).not.toHaveProperty("notes");
  expect(removed).not.toHaveProperty("successes");
  await expect(
    results.saveResult(player, voluntaryId, activeSource, input, null),
  ).rejects.toThrow();
  expect(
    (await results.listPlayerResults(player, terms.seasonId, null)).records,
  ).toEqual([assignedResult]);

  const strokesDrill = "fictional-strokes";
  const strokes = {
    drillId: strokesDrill,
    seasonId: terms.seasonId,
    versionId: "fictional-strokes-original",
    assignmentId: null,
  };
  await library.saveVersion({
    uid: coach,
    drillId: strokesDrill,
    versionId: strokes.versionId,
    expectedVersionId: null,
    protocol: {
      ...protocol,
      title: "Fictional stroke challenge",
      measurementType: "strokeCount",
      attemptsRequired: null,
      targetSuccesses: null,
      targetStrokes: 10,
    },
  });
  await expect(
    results.saveResult(player, randomUUID(), strokes, input, null),
  ).rejects.toThrow("positive whole number");
  const strokeResult = await results.saveResult(
    player,
    randomUUID(),
    strokes,
    { ...input, score: 12 },
    null,
  );
  expect(strokeResult).toMatchObject({
    attempts: null,
    successes: null,
    strokes: 12,
  });

  await assignmentRepo.cancelMember(assignmentId, player);
  await expect(
    results.removeResult(player, assignedResult.id, 1),
  ).rejects.toThrow("assignment");
  await assertFails(
    updateDoc(sessionRef(playerDb, assignedResult.id), {
      successes: 9,
      revision: 2,
      updatedAt: serverTimestamp(),
    }),
  );
  await library.archiveDrill(strokesDrill, strokes.versionId);
  await assertFails(
    updateDoc(sessionRef(playerDb, strokeResult.id), {
      strokes: 11,
      revision: 2,
      updatedAt: serverTimestamp(),
    }),
  );
  expect(await results.getResult(strokeResult.id)).toEqual(strokeResult);

  // Force a second page through the public reader and leave a corrupt record at the cursor.
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const batch = writeBatch(db);
    for (let index = 0; index < 61; index += 1) {
      const id = `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
      batch.set(doc(db, "teams", resultTeam, "drillResults", id), {
        ...raw,
        assignmentId,
        successes: index === 59 ? 11 : 9,
      });
    }
    await batch.commit();
  });
  const paged = await createDrillResults(coachDb, resultTeam).readProgress(
    terms.seasonId,
    { assignmentId },
  );
  expect(paged).toMatchObject({ invalidCount: 1, truncated: false });
  expect(paged.records).toHaveLength(61);
  expect(new Set(paged.records.map((record) => record.id)).size).toBe(61);
}, 45_000);
