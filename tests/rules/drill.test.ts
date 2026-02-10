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
import { createDrillLibrary } from "../../src/infrastructure/firebase/drillLibrary";

const teamId = "drill-rules-team";
const coach = "drill-coach";
const player = "drill-player";
const outsider = "drill-outsider";
const apps: FirebaseApp[] = [];
let environment: RulesTestEnvironment | undefined;

const putting = {
  title: "Fictional putting circle",
  category: "putting",
  setup: "Pick four spots.",
  instructions: "Hit five putts per spot.\nCount the makes.",
  estimatedMinutes: 10,
  measurementType: "successCount",
  attemptsRequired: 20,
  targetSuccesses: 18,
  targetStrokes: null,
} as const;

const upAndDown = {
  ...putting,
  title: "Fictional up-and-down test",
  category: "shortGame",
  measurementType: "strokeCount",
  attemptsRequired: null,
  targetSuccesses: null,
  targetStrokes: 24,
} as const;

function dbFor(uid: string, verified = true) {
  if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080")
    throw new Error("Run through test:rules.");
  const app = initializeApp(
    { projectId: "demo-redhawks-golf" },
    "drill-rules-" + apps.length,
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
    const batch = writeBatch(db);
    for (const [scope, uid, role] of [
      [teamId, coach, "coach"],
      [teamId, player, "player"],
      ["another-drill-team", outsider, "coach"],
    ] as const) {
      batch.set(doc(db, "teams", scope, "members", uid), {
        schemaVersion: 1,
        createdBy: coach,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        uid,
        role,
        status: "active",
        group: "unassigned",
        approvedBy: coach,
        joinedAt: serverTimestamp(),
        revokedAt: null,
        revokedBy: null,
      });
    }
    await batch.commit();
  });
});

afterAll(async () => {
  await Promise.all(apps.map(deleteApp));
  await environment?.cleanup();
});

function paths(db: Firestore, drillId: string, versionId: string) {
  const team = doc(db, "teams", teamId);
  return {
    team,
    root: doc(team, "drills", drillId),
    version: doc(team, "drillVersions", versionId),
  };
}

function createPair(
  db: Firestore,
  uid: string,
  drillId: string,
  versionId: string,
  protocol: typeof putting | typeof upAndDown,
  changes: Record<string, unknown> = {},
) {
  const { root, version } = paths(db, drillId, versionId);
  const batch = writeBatch(db);
  const audit = {
    schemaVersion: 1,
    createdBy: uid,
    createdAt: serverTimestamp(),
  };
  batch.set(root, {
    ...audit,
    title: protocol.title,
    category: protocol.category,
    active: true,
    currentVersionId: versionId,
    updatedAt: serverTimestamp(),
  });
  batch.set(version, {
    ...audit,
    ...protocol,
    drillId,
    versionNumber: 1,
    ...changes,
  });
  return batch.commit();
}

it("allows only paired coach writes and keeps player reads within the current active library", async () => {
  const owner = dbFor(coach);
  const viewer = dbFor(player);
  const unrelated = dbFor(outsider);
  const id = "putting-protocol";
  const v1 = "putting-initial";
  const v2 = "putting-revised";
  await assertFails(createPair(viewer, player, id, v1, putting));
  await assertFails(createPair(unrelated, outsider, id, v1, putting));
  const library = createDrillLibrary(owner, teamId);
  const input = {
    uid: coach,
    drillId: id,
    versionId: v1,
    expectedVersionId: null,
    protocol: putting,
  };
  const first = await library.saveVersion(input);
  expect(first.versionNumber).toBe(1);
  expect(await library.saveVersion(input)).toEqual(first);
  await assertSucceeds(getDocFromServer(paths(viewer, id, v1).version));
  await assertFails(getDocFromServer(paths(unrelated, id, v1).version));
  await assertFails(
    getDocFromServer(paths(dbFor(player, false), id, v1).version),
  );
  const { team, root, version } = paths(owner, id, v1);
  await assertFails(
    updateDoc(root, { title: "Different title", updatedAt: serverTimestamp() }),
  );
  await assertFails(updateDoc(version, { targetSuccesses: 17 }));
  await assertFails(deleteDoc(version));

  const revised = await library.saveVersion({
    ...input,
    versionId: v2,
    expectedVersionId: v1,
    protocol: { ...putting, targetSuccesses: 19 },
  });
  expect(revised).toMatchObject({ versionNumber: 2, targetSuccesses: 19 });
  expect(await library.getVersion(v1)).toEqual(first);
  expect(await library.saveVersion(input)).toEqual(first);
  expect((await library.listVersions(id, null)).records).toEqual([
    { ...revised, id: v2 },
    { ...first, id: v1 },
  ]);
  expect((await library.getDrill(id))?.currentVersionId).toBe(v2);
  await assertFails(getDocFromServer(paths(viewer, id, v1).version));
  await assertSucceeds(getDocFromServer(paths(viewer, id, v2).version));
  await expect(
    library.saveVersion({
      ...input,
      versionId: "putting-stale",
      expectedVersionId: v1,
    }),
  ).rejects.toMatchObject({ name: "DrillConflict" });

  const playerTeam = paths(viewer, id, v2).team;
  await assertSucceeds(
    getDocsFromServer(
      query(
        collection(playerTeam, "drills"),
        where("active", "==", true),
        limit(10),
      ),
    ),
  );
  await assertFails(
    getDocsFromServer(query(collection(playerTeam, "drills"), limit(10))),
  );
  await assertFails(
    getDocsFromServer(
      query(collection(playerTeam, "drillVersions"), limit(10)),
    ),
  );
  await assertSucceeds(
    getDocsFromServer(query(collection(team, "drillVersions"), limit(10))),
  );
  await assertFails(
    updateDoc(paths(viewer, id, v2).root, {
      active: false,
      updatedAt: serverTimestamp(),
    }),
  );
  await expect(library.archiveDrill(id, v1)).rejects.toMatchObject({
    name: "DrillConflict",
  });
  await library.archiveDrill(id, v2);
  await library.archiveDrill(id, v2);
  expect(
    (await library.listDrills("all", null)).records.find((row) => row.id === id)
      ?.active,
  ).toBe(false);
  expect(
    (
      await createDrillLibrary(viewer, teamId).listDrills("active", null)
    ).records.some((row) => row.id === id),
  ).toBe(false);
  await assertFails(getDocFromServer(paths(viewer, id, v2).version));
  expect(await library.getVersion(v1)).toEqual(first);
  expect(await library.getVersion(v2)).toEqual(revised);
});

it("rejects malformed measurements, mislinked versions and orphan protocols", async () => {
  const db = dbFor(coach);
  const id = "stroke-protocol";
  const version = "stroke-initial";
  await assertFails(
    createPair(db, coach, id, version, putting, { targetSuccesses: 21 }),
  );
  await assertFails(
    createPair(db, coach, id, version, upAndDown, { attemptsRequired: 9 }),
  );
  await assertFails(
    createPair(db, coach, id, version, upAndDown, { instructions: "\n  " }),
  );
  await assertFails(
    createPair(db, coach, id, version, upAndDown, { title: "Different title" }),
  );
  await assertFails(
    createPair(db, coach, id, version, upAndDown, { versionNumber: 2 }),
  );
  const refs = paths(db, id, version);
  await assertFails(
    setDoc(refs.version, {
      ...upAndDown,
      schemaVersion: 1,
      createdAt: serverTimestamp(),
      createdBy: coach,
      drillId: id,
      versionNumber: 1,
    }),
  );
  await assertSucceeds(createPair(db, coach, id, version, upAndDown));
  expect((await getDocFromServer(refs.version)).get("targetStrokes")).toBe(24);
});
