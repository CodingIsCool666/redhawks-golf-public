import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import type { RulesTestContext } from "@firebase/rules-unit-testing";
import { deleteApp, initializeApp } from "firebase/app";
import {
  connectFirestoreEmulator,
  doc,
  getDocFromServer,
  initializeFirestore,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import type { Firestore } from "firebase/firestore";
import { expect, it } from "vitest";
import { z } from "zod";
import { publishDrillAssignment } from "../../src/application/golf/assignments";
import { loadSchedule } from "../../src/application/golf/schedule";
import { officialRoundId } from "../../src/domain/golf/values";
import { createCourseLibrary } from "../../src/infrastructure/firebase/courseLibrary";
import { createDrillAssignments } from "../../src/infrastructure/firebase/drillAssignments";
import { createDrillLibrary } from "../../src/infrastructure/firebase/drillLibrary";
import { createDrillResults } from "../../src/infrastructure/firebase/drillResults";
import { createEventRepository } from "../../src/infrastructure/firebase/eventRepository";
import { firestoreRound } from "../../src/infrastructure/firebase/golfConverters";
import { createOfficialRoundRepository } from "../../src/infrastructure/firebase/officialRoundRepository";
import { createPracticeRepository } from "../../src/infrastructure/firebase/practiceRepository";
import { createSeasonExportService } from "../../src/infrastructure/firebase/seasonExport";
import { inspectSeasonPackage } from "../../src/infrastructure/firebase/seasonRecovery";
import {
  fixtureDate,
  fixtureSeason,
  fixtureSegment,
  fixtureSubmission,
} from "../fixtures/golf";

const run = promisify(execFile);
const team = "recovery-fixture-team";
const coach = "recovery-fixture-coach";
const player = "recovery-fixture-player";
const shortGame = {
  h01: { upAndDown: false, proximityFeet: 0, strokesInside160: 3 },
  h04: { upAndDown: true, proximityFeet: 20, strokesInside160: 4 },
};
const event = "recovery-invitational";
const eventRound = "recovery-invitational-round";
const course = "cedar-course";
const tee = "cedar-blue";
const drill = "recovery-putting";
const version = "recovery-putting-v1";
const title = "Five short putts";
const assignment = "9e0d309e-810e-4000-8000-123456789001";
const session = "9e0d309e-810e-4000-8000-123456789002";
const clock = () => new Date("2026-09-25T18:00:00Z");
const stamp = new Timestamp(1790092800, 123456000);
const audit = {
  schemaVersion: 1,
  createdBy: coach,
  createdAt: stamp,
  updatedAt: stamp,
};
const settings = {
  ...audit,
  name: "Recovery Fixture Team",
  timezone: "America/Chicago",
  activeSeasonId: fixtureSeason,
  activePolicyId: null,
  rankingVisibility: "coachOnly",
};

async function provision(db: ReturnType<RulesTestContext["firestore"]>) {
  await setDoc(doc(db, "teams", team), settings);
}

async function seedSource(db: ReturnType<RulesTestContext["firestore"]>) {
  await provision(db);
  const root = doc(db, "teams", team);
  const batch = writeBatch(db);
  batch.set(doc(root, "seasons", fixtureSeason), {
    ...audit,
    name: "Fictional Fall",
    startsOn: "2026-08-20",
    endsOn: "2026-11-30",
    status: "active",
  });
  for (const uid of [coach, player]) {
    batch.set(doc(root, "members", uid), {
      ...audit,
      uid,
      role: uid === coach ? "coach" : "player",
      status: "active",
      group: "unassigned",
      joinedAt: stamp,
      approvedBy: coach,
      revokedAt: null,
      revokedBy: null,
    });
  }
  batch.set(doc(root, "roster", player), {
    ...audit,
    uid: player,
    displayName: "Fictional player",
    group: "unassigned",
    active: true,
  });
  batch.set(doc(root, "rankingPolicies", "recovery-gross"), {
    schemaVersion: 1,
    version: 1,
    seasonId: fixtureSeason,
    name: "Fictional gross policy",
    length: 18,
    tieDecimals: 1,
    groupMode: "team",
    eligibleKinds: ["tournament"],
    metric: "grossMean",
    windowSize: 5,
    minimumRounds: 1,
    createdBy: coach,
    createdAt: stamp,
  });
  await batch.commit();
}

async function createSeasonRecords(coachDb: Firestore, playerDb: Firestore) {
  const courses = createCourseLibrary(coachDb, team);
  await courses.saveCourse(
    coach,
    course,
    { name: "Cedar Bluff", active: true },
    null,
  );
  await courses.saveTee(
    coach,
    tee,
    {
      courseId: course,
      label: "Blue tees",
      active: true,
      ratingCategory: "Sample category",
      segments: { full18: fixtureSegment("full18") },
    },
    null,
  );
  const events = createEventRepository(coachDb, team);
  await events.saveEvent(
    coach,
    event,
    fixtureSeason,
    { name: "Fictional Invitational", type: "tournament" },
    null,
  );
  await events.saveRound(
    coach,
    eventRound,
    event,
    {
      sequence: 1,
      playedOn: fixtureDate,
      tee: {
        courseId: course,
        teeId: tee,
        teeVersion: 1,
        segmentKey: "full18",
      },
    },
    null,
  );
  const setup = await events.getRound(eventRound);
  if (!setup) throw new Error("The recovery fixture setup is missing.");
  const schedule = () =>
    loadSchedule(
      createEventRepository(playerDb, team),
      createOfficialRoundRepository(playerDb, team, clock),
      fixtureSeason,
      player,
    );
  await events.postLineup(eventRound, [player], setup.updatedAt, null);
  const posted = await events.getLineup(eventRound);
  if (!posted) throw new Error("Lineup was not posted.");
  expect(await schedule()).toMatchObject({
    incomplete: false,
    items: [
      {
        selected: true,
        scorecardId: null,
        players: [{ name: "Fictional player", self: true }],
      },
    ],
  });
  await expect(
    events.postLineup(eventRound, [], setup.updatedAt, null),
  ).rejects.toMatchObject({ code: "conflict" });
  await events.postLineup(eventRound, [], setup.updatedAt, posted.updatedAt);
  expect((await schedule()).items[0]).toMatchObject({
    selected: false,
    players: [],
  });
  await events.confirmRoundEntries(
    coach,
    eventRound,
    [player],
    setup.updatedAt,
  );
  await events.createOfficialSlot(coach, eventRound, player);
  expect((await schedule()).items[0]).toMatchObject({
    selected: true,
    scorecardId: officialRoundId(event, eventRound, player),
    players: [{ name: "Fictional player", self: true }],
  });
  const official = createOfficialRoundRepository(coachDb, team, clock);
  const slot = officialRoundId(event, eventRound, player);
  await official.confirmResult(coach, slot, {
    outcome: "completed",
    grossScore: 78,
  });
  await official.correctResult(coach, slot, {
    result: { outcome: "completed", grossScore: 77 },
    playedOn: fixtureDate,
    reason: "Fictional result sheet correction",
    baseResultRevision: 1,
    tee: null,
  });
  const practice = fixtureSubmission(901, player, 74);
  await createPracticeRepository(playerDb, team, clock).savePractice(player, {
    ...practice,
    detail: { ...practice.detail, shortGame },
  });

  await createDrillLibrary(coachDb, team).saveVersion({
    uid: coach,
    drillId: drill,
    versionId: version,
    expectedVersionId: null,
    protocol: {
      title,
      category: "putting",
      setup: "Mark a short distance from the hole.",
      instructions: "Record how many putts go in.",
      estimatedMinutes: 5,
      measurementType: "successCount",
      attemptsRequired: 5,
      targetSuccesses: 3,
      targetStrokes: null,
    },
  });
  const assignments = createDrillAssignments(coachDb, team);
  await assignments.beginPreparation({
    uid: coach,
    id: assignment,
    playerIds: [player],
    terms: {
      seasonId: fixtureSeason,
      drillId: drill,
      versionId: version,
      title,
      requiredSessions: 1,
      targetSuccesses: 3,
      targetStrokes: null,
      startsOn: fixtureDate,
      dueOn: null,
    },
  });
  await publishDrillAssignment(assignments, coach, assignment, () => undefined);
  await createDrillResults(playerDb, team, clock).saveResult(
    player,
    session,
    {
      seasonId: fixtureSeason,
      drillId: drill,
      versionId: version,
      assignmentId: assignment,
    },
    { performedOn: fixtureDate, score: 0, notes: null },
    null,
  );
  return { slot, practiceId: practice.roundId };
}

const envelope = z.looseObject({
  checksum: z.string(),
  counts: z.record(z.string(), z.number()),
  collections: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
});

function signed(payload: Omit<z.infer<typeof envelope>, "checksum">) {
  return {
    ...payload,
    checksum: createHash("sha256")
      .update(JSON.stringify(payload))
      .digest("hex"),
  };
}

it("E13 restores a validated coach package with equivalent records and scoped history", async () => {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (host !== "127.0.0.1:8080")
    throw new Error("Run through test:integration.");
  const firestore = { host: "127.0.0.1", port: 8080 };
  const source = await initializeTestEnvironment({
    projectId: "demo-redhawks-golf",
    firestore,
  });
  const destination = await initializeTestEnvironment({
    projectId: "demo-redhawks-restore",
    firestore,
  });
  const directory = await mkdtemp(join(tmpdir(), "redhawks-recovery-test-"));
  const file = join(directory, "coach-season.json");
  const script = fileURLToPath(
    new URL("../../scripts/restore-season.mjs", import.meta.url),
  );
  const command = ["--experimental-transform-types", script, file];
  const apps = [coach, player].map((uid) =>
    initializeApp({ projectId: "demo-redhawks-golf" }, uid),
  );
  function sourceClient(uid: string) {
    const app = apps.find((candidate) => candidate.name === uid);
    if (!app) throw new Error("The recovery client fixture is missing.");
    const client = initializeFirestore(app, {});
    connectFirestoreEmulator(client, firestore.host, firestore.port, {
      mockUserToken: { sub: uid, email_verified: true },
    });
    return client;
  }
  try {
    await source.withSecurityRulesDisabled((context) =>
      seedSource(context.firestore()),
    );
    await destination.withSecurityRulesDisabled((context) =>
      provision(context.firestore()),
    );
    const sourceCoach = sourceClient(coach);
    const sourcePlayer = sourceClient(player);
    const { slot, practiceId } = await createSeasonRecords(
      sourceCoach,
      sourcePlayer,
    );
    const exportFile = await createSeasonExportService(
      sourceCoach,
      team,
    ).prepare(
      { uid: coach, role: "coach" },
      {
        seasonId: fixtureSeason,
        format: "json",
        kind: "all",
        length: "all",
      },
      new AbortController().signal,
    );
    const { checksum, ...payload } = envelope.parse(
      JSON.parse(exportFile.content),
    );
    const expected = inspectSeasonPackage(JSON.parse(exportFile.content));
    expect(expected.counts).toEqual({
      seasons: 1,
      courses: 1,
      tees: 1,
      events: 1,
      eventRounds: 1,
      eventRoundEntries: 1,
      rounds: 2,
      corrections: 1,
      rankingPolicies: 1,
      drills: 1,
      drillVersions: 1,
      assignments: 1,
      assignmentMembers: 1,
      drillResults: 1,
    });
    expect(() =>
      inspectSeasonPackage({ ...payload, checksum: "0".repeat(64) }),
    ).toThrow("checksum does not match");
    const events = payload.collections.events ?? [];
    expect(() =>
      inspectSeasonPackage(
        signed({
          ...payload,
          counts: { ...payload.counts, events: 2 },
          collections: {
            ...payload.collections,
            events: [...events, ...events],
          },
        }),
      ),
    ).toThrow("duplicate record");
    expect(() =>
      inspectSeasonPackage(
        signed({
          ...payload,
          counts: { ...payload.counts, events: 0 },
          collections: { ...payload.collections, events: [] },
        }),
      ),
    ).toThrow("refers to a missing event");

    await writeFile(file, exportFile.content);
    const dryRun = await run(process.execPath, command, {
      env: { ...process.env, FIRESTORE_EMULATOR_HOST: "" },
    });
    expect(JSON.parse(dryRun.stdout)).toMatchObject({
      mode: "dry-run",
      counts: expected.counts,
      checksum,
    });
    await expect(
      run(process.execPath, [...command, "--apply"], {
        env: { ...process.env, FIRESTORE_EMULATOR_HOST: "192.0.2.1:8080" },
      }),
    ).rejects.toMatchObject({
      stderr: expect.stringContaining("loopback address"),
    });
    await destination.withSecurityRulesDisabled(async (context) => {
      expect(
        (
          await getDocFromServer(
            doc(context.firestore(), "teams", team, "seasons", fixtureSeason),
          )
        ).exists(),
      ).toBe(false);
    });

    const applied = await run(process.execPath, [...command, "--apply"]);
    expect(JSON.parse(applied.stdout)).toMatchObject({
      mode: "applied",
      restored: expected.records.length,
      verified: expected.records.length,
      counts: expected.counts,
      checksum,
    });
    const retried = await run(process.execPath, [...command, "--apply"]);
    expect(JSON.parse(retried.stdout)).toMatchObject({
      restored: 0,
      verified: expected.records.length,
    });
    await destination.withSecurityRulesDisabled(async (context) => {
      const restored = context.firestore();
      for (const record of expected.records) {
        expect(
          (await getDocFromServer(doc(restored, record.path))).data(),
        ).toEqual(record.data);
      }
      expect(
        (
          await getDocFromServer(
            doc(restored, "teams", team, "seasons", fixtureSeason),
          )
        ).get("createdAt"),
      ).toEqual(stamp);
      expect(
        (
          await getDocFromServer(
            doc(restored, "teams", team, "rounds", slot, "corrections", "r-2"),
          )
        ).get("newResult.grossScore"),
      ).toBe(77);
      const savedPractice = await getDocFromServer(
        doc(restored, "teams", team, "rounds", practiceId),
      );
      expect(savedPractice.get("detail.shortGame")).toBe(
        JSON.stringify(
          Array.from({ length: 18 }, (_, index) =>
            index === 0 ? [false, 0, 3] : index === 3 ? [true, 20, 4] : null,
          ),
        ),
      );
      expect(
        firestoreRound(savedPractice.id, savedPractice.data()),
      ).toMatchObject({
        detail: { shortGame },
      });
      expect(
        (
          await getDocFromServer(
            doc(restored, "teams", team, "practiceAssignmentState", "release"),
          )
        ).get("releaseNumber"),
      ).toBe(1);
      expect(
        (
          await getDocFromServer(
            doc(restored, "teams", team, "members", player),
          )
        ).exists(),
      ).toBe(false);
      await updateDoc(doc(restored, "teams", team, "rounds", practiceId), {
        "result.grossScore": 75,
      });
    });
    await expect(
      run(process.execPath, [...command, "--apply"]),
    ).rejects.toMatchObject({
      stderr: expect.stringContaining("An existing rounds record differs"),
    });
    await destination.withSecurityRulesDisabled(async (context) => {
      expect(
        (
          await getDocFromServer(
            doc(context.firestore(), "teams", team, "rounds", practiceId),
          )
        ).get("result.grossScore"),
      ).toBe(75);
    });
  } finally {
    await Promise.all([
      source.cleanup(),
      destination.cleanup(),
      ...apps.map(deleteApp),
    ]);
    await unlink(file).catch((error: unknown) => {
      if (
        !(error instanceof Error) ||
        !("code" in error) ||
        error.code !== "ENOENT"
      )
        throw error;
    });
    await rmdir(directory);
  }
}, 60_000);
