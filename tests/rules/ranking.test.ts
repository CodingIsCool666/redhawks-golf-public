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
  Timestamp,
  collection,
  connectFirestoreEmulator,
  doc,
  getDocFromServer,
  getDocsFromServer,
  initializeFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import type { Firestore } from "firebase/firestore";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { RankingPreview } from "../../src/application/golf/rankingPreview";
import { publishRanking } from "../../src/application/golf/rankingPublisher";
import { versionRankingPolicy } from "../../src/domain/golf/ranking";
import type { RankingAudienceEntry } from "../../src/domain/golf/rankingPublication";
import {
  rankingChunkId,
  rankingChunkCount,
  rankingChunkSize,
  rankingChunksPerPart,
  rankingPartCount,
  unpublishedRankingState,
} from "../../src/domain/golf/rankingPublication";
import { teamSchema } from "../../src/domain/identity/schemas";
import { createRankingPublicationStore } from "../../src/infrastructure/firebase/rankingPublicationStore";
import { timestampFields } from "../../src/infrastructure/firebase/timestamps";

const season = "ranking-season";
const teamIds = {
  coachOnly: "ranking-coach",
  ownOnly: "ranking-own",
  team: "ranking-team",
};
const coach = "ranking-coach-user";
const player = "ranking-player";
const teammate = "ranking-teammate";
const latePlayer = "ranking-late-player";
const outsider = "ranking-outsider";
const computedAt = Timestamp.fromMillis(Date.parse("2026-09-29T18:00:00Z"));
const sourceFingerprint = "0".repeat(64);
const adapterTeam = "ranking-adapter";
const privacyTeam = "ranking-privacy";
const revocationTeam = "ranking-revocation";
const seasonTeam = "ranking-season-switch";
const nextSeason = "ranking-next-season";
const apps: FirebaseApp[] = [];
let environment: RulesTestEnvironment | undefined;

function dbFor(uid: string, emailVerified = true) {
  if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080")
    throw new Error("Run through test:rules.");
  const app = initializeApp(
    { projectId: "demo-redhawks-golf" },
    "ranking-rules-" + apps.length,
  );
  apps.push(app);
  const db = initializeFirestore(app, {});
  connectFirestoreEmulator(db, "127.0.0.1", 8080, {
    mockUserToken: { sub: uid, email_verified: emailVerified },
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
    const audit = {
      schemaVersion: 1,
      createdBy: coach,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const batch = writeBatch(db);
    for (const [visibility, id] of [
      ...Object.entries(teamIds),
      ["ownOnly", adapterTeam],
      ["team", privacyTeam],
      ["team", revocationTeam],
      ["team", seasonTeam],
    ] as const) {
      const team = doc(db, "teams", id);
      batch.set(team, {
        ...audit,
        updatedAt: computedAt,
        name: "Fictional Ranking Team",
        timezone: "America/Chicago",
        activeSeasonId: season,
        rankingVisibility: visibility,
        activePolicyId: null,
      });
      batch.set(doc(team, "seasons", season), {
        ...audit,
        name: "Fictional season",
        startsOn: "2026-08-15",
        endsOn: "2026-11-30",
        status: "active",
      });
      if (id === seasonTeam)
        batch.set(doc(team, "seasons", nextSeason), {
          ...audit,
          name: "Fictional spring season",
          startsOn: "2027-02-01",
          endsOn: "2027-05-30",
          status: "active",
        });
      for (const uid of [coach, player, teammate, latePlayer]) {
        batch.set(doc(team, "members", uid), {
          ...audit,
          uid,
          status: "active",
          role: uid === coach ? "coach" : "player",
          group: "unassigned",
          joinedAt: serverTimestamp(),
          approvedBy: coach,
          revokedBy: null,
          revokedAt: null,
        });
        if (uid !== coach) {
          batch.set(doc(team, "roster", uid), {
            ...audit,
            uid,
            displayName: "Sample " + uid,
            group: "unassigned",
            active: true,
          });
        }
      }
    }
    batch.set(doc(db, "teams", "ranking-other-team", "members", outsider), {
      ...audit,
      uid: outsider,
      status: "active",
      role: "coach",
      group: "unassigned",
      joinedAt: serverTimestamp(),
      approvedBy: outsider,
      revokedBy: null,
      revokedAt: null,
    });
    await batch.commit();
  });
});

afterAll(async () => {
  await Promise.all(apps.map(deleteApp));
  await environment?.cleanup();
});

type Visibility = keyof typeof teamIds;

function refs(db: Firestore, teamId: string, id: string) {
  const team = doc(db, "teams", teamId);
  const pub = doc(team, "rankingPublications", id);
  return {
    team,
    pub,
    build: doc(pub, "build", "manifest"),
    policy: doc(team, "rankingPolicies", id),
    state: doc(team, "rankingState", season),
    audience: (id: string) => doc(pub, "audiences", id),
    chunk: (id: number) => doc(pub, "teamChunks", rankingChunkId(id)),
    part: (id: number) => doc(pub, "teamParts", String(id)),
  };
}

function entry(uid: string, rank = 1): RankingAudienceEntry {
  return {
    playerId: uid,
    displayName: `Sample ${rank}`,
    rank,
    provisional: false,
    eligibleRounds: 5,
    roundsUsed: 5,
    metricTenths: rank + 749,
    group: null,
  };
}

function begin(
  id: string,
  visibility: Visibility,
  entries: RankingAudienceEntry[],
  teamUpdatedAt = computedAt,
) {
  return {
    schemaVersion: 2,
    seasonId: season,
    policyId: id,
    computedAt,
    visibility,
    playerIds: entries.map(({ playerId }) => playerId),
    cursor: 0,
    createdAt: serverTimestamp(),
    createdBy: coach,
    sourceFingerprint,
    teamUpdatedAt,
  };
}

function audience(
  id: string,
  entries: RankingAudienceEntry[],
  playerId: string | null = null,
) {
  return {
    schemaVersion: 1,
    audienceType: playerId === null ? "team" : "player",
    playerId,
    seasonId: season,
    policyId: id,
    computedAt,
    entries,
  };
}

function activate(
  db: Firestore,
  teamId: string,
  id: string,
  visibility: Visibility,
  players: number,
  version = 1,
  sharingMinimum = 5,
) {
  const { team, policy, pub, state } = refs(db, teamId, id);
  const batch = writeBatch(db);
  batch.set(policy, {
    schemaVersion: 1,
    version,
    seasonId: season,
    name: "Fictional ranking policy",
    eligibleKinds: ["tournament"],
    length: 18,
    metric: "grossMean",
    windowSize: 10,
    minimumRounds: 5,
    tieDecimals: 1,
    groupMode: "team",
    createdBy: coach,
    createdAt: serverTimestamp(),
  });
  batch.set(pub, {
    schemaVersion: 1,
    seasonId: season,
    policyId: id,
    policyVersion: version,
    rankingType: "overall",
    cohort: "Active team players",
    visibility,
    computedAt,
    publishedAt: serverTimestamp(),
    publishedBy: coach,
    eligibleCount: players,
    provisionalCount: 0,
    pendingSlotCount: 0,
    exclusionCounts: {
      missingSlots: 0,
      unlockedPlayedRounds: 0,
      cancelled: 0,
      nonCompleted: 0,
      missingRating: 0,
      outsideSelection: 0,
    },
    acknowledgedIncomplete: false,
    sourceFingerprint,
    sourceCutoffLabel: "Fictional season records",
  });
  batch.set(state, {
    schemaVersion: 2,
    activePublicationId: id,
    policyId: id,
    publishedAt: serverTimestamp(),
    sharing:
      visibility === "coachOnly"
        ? null
        : {
            visibility,
            computedAt,
            policy: {
              metric: "grossMean",
              eligibleKinds: ["tournament"],
              windowSize: 10,
              minimumRounds: sharingMinimum,
            },
          },
  });
  batch.update(team, { activePolicyId: id, updatedAt: serverTimestamp() });
  return batch.commit();
}

async function prepareFullAudience(
  owner: ReturnType<typeof refs>,
  id: string,
  entries: RankingAudienceEntry[],
  scope: "coach" | "team" = "coach",
) {
  for (let index = 0; index < rankingChunkCount; index += 1) {
    const start = index * rankingChunkSize;
    await assertSucceeds(
      setDoc(owner.chunk(index), {
        schemaVersion: 1,
        entries: entries.slice(start, start + rankingChunkSize),
      }),
    );
  }
  const partSize = rankingChunkSize * rankingChunksPerPart;
  for (let index = 0; index < rankingPartCount; index += 1) {
    const start = index * partSize;
    await assertSucceeds(
      setDoc(owner.part(index), {
        schemaVersion: 1,
        entries: entries.slice(start, start + partSize),
      }),
    );
  }
  await assertSucceeds(
    setDoc(owner.audience(scope), {
      ...audience(id, entries),
      audienceType: scope,
    }),
  );
}

it("requires current coaches and a linked atomic publication", async () => {
  const id = "coach-board";
  const team = teamIds.coachOnly;
  const entries = [entry(player)];
  const owner = dbFor(coach);
  const playerDb = dbFor(player);
  const foreignDb = dbFor(outsider);
  const coachRefs = refs(owner, team, id);
  const playerRefs = refs(playerDb, team, id);
  await assertFails(setDoc(playerRefs.build, begin(id, "coachOnly", entries)));
  await assertFails(
    setDoc(refs(foreignDb, team, id).build, begin(id, "coachOnly", entries)),
  );
  await assertFails(
    updateDoc(coachRefs.team, {
      activePolicyId: id,
      updatedAt: serverTimestamp(),
    }),
  );
  await assertFails(activate(owner, team, id, "coachOnly", 1));
  await assertSucceeds(
    setDoc(coachRefs.build, begin(id, "coachOnly", entries)),
  );
  await assertFails(activate(owner, team, id, "coachOnly", 1));
  await assertFails(setDoc(coachRefs.audience("team"), audience(id, entries)));
  await prepareFullAudience(coachRefs, id, entries);
  await assertSucceeds(activate(owner, team, id, "coachOnly", 1));
  expect(
    (await getDocFromServer(playerRefs.state)).get("activePublicationId"),
  ).toBe(id);
  const playerRead = createRankingPublicationStore(playerDb, team);
  expect(await playerRead.loadPlayerRanking(season, player)).toEqual({
    status: "coachOnly",
  });
  await assertFails(getDocFromServer(playerRefs.pub));
  await assertFails(getDocFromServer(playerRefs.policy));
  await assertFails(getDocFromServer(playerRefs.build));
  await assertFails(getDocFromServer(playerRefs.audience("team")));
  await assertFails(getDocFromServer(playerRefs.audience("coach")));
  await assertFails(
    getDocFromServer(refs(dbFor(player, false), team, id).state),
  );
  expect(
    (await getDocFromServer(coachRefs.audience("coach"))).get("entries"),
  ).toEqual(entries);
  await assertFails(updateDoc(coachRefs.pub, { acknowledgedIncomplete: true }));
});

it("keeps own-only audiences private until the last planned player is prepared", async () => {
  const id = "own-board";
  const team = teamIds.ownOnly;
  const owner = dbFor(coach);
  const viewer = dbFor(player);
  const ownerRefs = refs(owner, team, id);
  const viewerRefs = refs(viewer, team, id);
  const lateViewer = dbFor(latePlayer);
  const ownReader = createRankingPublicationStore(viewer, team);
  const lateReader = createRankingPublicationStore(lateViewer, team);
  const firstEntry = entry(player);
  const secondEntry = entry(teammate, 2);
  const entries = [firstEntry, secondEntry];
  await assertSucceeds(setDoc(ownerRefs.build, begin(id, "ownOnly", entries)));
  await assertFails(
    setDoc(
      ownerRefs.audience("p_" + teammate),
      audience(id, [secondEntry], teammate),
    ),
  );
  await assertFails(updateDoc(ownerRefs.build, { cursor: 2 }));
  const first = writeBatch(owner);
  first.set(
    ownerRefs.audience("p_" + player),
    audience(id, [firstEntry], player),
  );
  first.update(ownerRefs.build, { cursor: 1 });
  await assertSucceeds(first.commit());
  await assertFails(getDocFromServer(viewerRefs.audience("p_" + player)));
  await assertFails(activate(owner, team, id, "ownOnly", 2));

  const second = writeBatch(owner);
  second.set(
    ownerRefs.audience("p_" + teammate),
    audience(id, [secondEntry], teammate),
  );
  second.update(ownerRefs.build, { cursor: 2 });
  await assertSucceeds(second.commit());
  await assertFails(activate(owner, team, id, "ownOnly", 2, 1, 4));
  await assertSucceeds(activate(owner, team, id, "ownOnly", 2));
  expect(
    (await getDocFromServer(viewerRefs.audience("p_" + player))).get("entries"),
  ).toEqual([firstEntry]);
  expect(await ownReader.loadPlayerRanking(season, player)).toMatchObject({
    status: "shared",
    sharing: {
      visibility: "ownOnly",
      computedAt: computedAt.toMillis(),
      policy: { minimumRounds: 5, metric: "grossMean" },
    },
    entries: [firstEntry],
  });
  expect(await lateReader.loadPlayerRanking(season, latePlayer)).toMatchObject({
    status: "shared",
    entries: [],
  });
  await assertFails(getDocFromServer(viewerRefs.audience("p_" + teammate)));
  await assertFails(getDocFromServer(viewerRefs.audience("p_" + latePlayer)));
  await assertFails(
    getDocsFromServer(query(collection(viewerRefs.pub, "audiences"), limit(2))),
  );
  await assertFails(getDocFromServer(viewerRefs.pub));
  await assertFails(
    updateDoc(ownerRefs.audience("p_" + player), { entries: [] }),
  );

  const next = "coach-replacement";
  const replacement = refs(owner, team, next);
  const revisedAt: unknown = (await getDocFromServer(replacement.team)).get(
    "updatedAt",
  );
  if (!(revisedAt instanceof Timestamp))
    throw new Error("The publication did not update the team audit time.");
  await assertSucceeds(
    setDoc(replacement.build, begin(next, "coachOnly", entries, revisedAt)),
  );
  await prepareFullAudience(replacement, next, entries);
  await assertSucceeds(activate(owner, team, next, "coachOnly", 2, 2));
  await assertFails(getDocFromServer(viewerRefs.audience("p_" + player)));
  expect(await ownReader.loadPlayerRanking(season, player)).toEqual({
    status: "coachOnly",
  });
  await assertFails(activate(owner, team, id, "ownOnly", 2, 3));
});

it("validates and publishes sixty team entries through private bounded chunks", async () => {
  const id = "full-team-board";
  const team = teamIds.team;
  const owner = dbFor(coach);
  const viewer = dbFor(player);
  const ownerRefs = refs(owner, team, id);
  const viewerRefs = refs(viewer, team, id);
  const reader = createRankingPublicationStore(viewer, team);
  expect(await reader.loadPlayerRanking(season, player)).toEqual({
    status: "unpublished",
  });
  const entries = Array.from({ length: 60 }, (_, index) =>
    entry(index === 0 ? player : "synthetic-" + index, index + 1),
  );
  await assertFails(
    setDoc(ownerRefs.build, begin(id, "team", [...entries, entry("too-many")])),
  );
  await assertSucceeds(setDoc(ownerRefs.build, begin(id, "team", entries)));
  await assertFails(setDoc(ownerRefs.audience("team"), audience(id, entries)));
  const malformed = entries
    .slice(0, rankingChunkSize)
    .map((row, index) =>
      index === rankingChunkSize - 1
        ? { ...row, privateNotes: "Fictional private field" }
        : row,
    );
  await assertFails(
    setDoc(ownerRefs.chunk(0), { schemaVersion: 1, entries: malformed }),
  );
  for (let chunk = 0; chunk < rankingChunkCount; chunk += 1) {
    await assertSucceeds(
      setDoc(ownerRefs.chunk(chunk), {
        schemaVersion: 1,
        entries: entries.slice(
          chunk * rankingChunkSize,
          (chunk + 1) * rankingChunkSize,
        ),
      }),
    );
  }
  await assertFails(getDocFromServer(viewerRefs.chunk(0)));
  const partSize = rankingChunkSize * rankingChunksPerPart;
  await assertFails(
    setDoc(ownerRefs.part(0), {
      schemaVersion: 1,
      entries: entries.slice(0, partSize).reverse(),
    }),
  );
  for (let part = 0; part < rankingPartCount; part += 1) {
    await assertSucceeds(
      setDoc(ownerRefs.part(part), {
        schemaVersion: 1,
        entries: entries.slice(part * partSize, (part + 1) * partSize),
      }),
    );
  }
  await assertFails(getDocFromServer(viewerRefs.part(0)));
  await assertFails(
    setDoc(ownerRefs.audience("team"), audience(id, [...entries].reverse())),
  );
  await assertSucceeds(
    setDoc(ownerRefs.audience("team"), audience(id, entries)),
  );
  await assertFails(getDocFromServer(viewerRefs.audience("team")));
  await assertSucceeds(activate(owner, team, id, "team", 60));
  expect(
    (await getDocFromServer(viewerRefs.audience("team"))).get("entries"),
  ).toEqual(entries);
  expect(await reader.loadPlayerRanking(season, player)).toMatchObject({
    status: "shared",
    sharing: {
      visibility: "team",
      policy: { eligibleKinds: ["tournament"], windowSize: 10 },
    },
    entries,
  });
  await assertFails(getDocFromServer(viewerRefs.pub));
  await assertFails(
    setDoc(
      ownerRefs.audience("p_" + player),
      audience(id, [entry(player)], player),
    ),
  );
});

it("rechecks a staged snapshot and resumes only the reviewed publication attempt", async () => {
  const id = "ranking-reviewed-attempt";
  const owner = dbFor(coach);
  const viewer = refs(dbFor(player), adapterTeam, id);
  const store = createRankingPublicationStore(owner, adapterTeam);
  const preview: RankingPreview = {
    policy: versionRankingPolicy(
      {
        seasonId: season,
        name: "Fixture ranking",
        eligibleKinds: ["qualifier"],
        length: 18,
        metric: "grossMean",
        windowSize: 5,
        minimumRounds: 1,
        tieDecimals: 1,
        groupMode: "team",
      },
      { createdBy: coach, createdAt: computedAt.toMillis() },
      null,
    ),
    visibility: "ownOnly",
    currentVisibility: "ownOnly",
    sourceFingerprint,
    activePolicyId: null,
    teamUpdatedAt: computedAt.toMillis(),
    timeZone: "America/Chicago",
    ranking: {
      asOf: computedAt.toMillis(),
      entries: [
        {
          ...entry(player),
          group: "unassigned",
          eligibleRounds: 7,
          roundsUsed: ["slot-1", "slot-2", "slot-3", "slot-4", "slot-5"],
        },
      ],
      rankedCount: 1,
      provisionalCount: 0,
      excluded: {
        duplicateSlots: 0,
        inactivePlayer: 0,
        wrongLength: 0,
        outsideCutoff: 0,
        unavailable: 0,
        pending: 1,
        cancelled: 0,
        nonCompleted: 0,
        missingRating: 0,
      },
    },
    missingSlots: 0,
    unlockedPlayedRounds: 0,
    unreadable: 0,
    activePlayers: 1,
  };
  const selection = { uid: coach, publicationId: id, preview, store };
  const currentSource = async () => preview;
  await expect(
    publishRanking({
      ...selection,
      acknowledged: false,
      loadPreview: currentSource,
    }),
  ).rejects.toMatchObject({ code: "incomplete" });
  let checked = false;
  await expect(
    publishRanking({
      ...selection,
      acknowledged: true,
      loadPreview: async () => {
        if (checked) return { ...preview, sourceFingerprint: "1".repeat(64) };
        checked = true;
        return preview;
      },
    }),
  ).rejects.toMatchObject({ code: "stale" });
  expect(await store.latestReceipt(season)).toBeNull();
  await assertFails(getDocFromServer(viewer.audience("p_" + player)));

  const receipt = await publishRanking({
    ...selection,
    acknowledged: true,
    loadPreview: currentSource,
  });
  expect(receipt).toMatchObject({
    policyId: id,
    policyVersion: 1,
    visibility: "ownOnly",
    acknowledgedIncomplete: true,
    pendingSlotCount: 1,
  });
  expect(receipt.publishedAt).toBeGreaterThan(receipt.computedAt);
  expect(await store.latestReceipt(season)).toEqual(receipt);
  expect(
    (await getDocFromServer(viewer.audience("p_" + player))).get("entries"),
  ).toEqual([{ ...entry(player), eligibleRounds: 7, group: "unassigned" }]);
  const confirmedAgain = await publishRanking({
    ...selection,
    acknowledged: true,
    loadPreview: async () => {
      throw new Error("A confirmed attempt must return its saved receipt.");
    },
  });
  expect(confirmedAgain).toEqual(receipt);
  if (!environment)
    throw new Error("The Rules test emulator was not initialized.");
  const savedAt: unknown = (
    await getDocFromServer(refs(owner, adapterTeam, id).state)
  ).get("publishedAt");
  if (!(savedAt instanceof Timestamp))
    throw new Error("The published timestamp was not acknowledged.");
  await environment.withSecurityRulesDisabled(async (context) =>
    setDoc(
      doc(context.firestore(), "teams", adapterTeam, "rankingState", season),
      {
        schemaVersion: 1,
        activePublicationId: id,
        policyId: id,
        publishedAt: savedAt,
      },
    ),
  );
  expect(await store.latestReceipt(season)).toEqual(receipt);
  expect(
    await createRankingPublicationStore(
      dbFor(player),
      adapterTeam,
    ).loadPlayerRanking(season, player),
  ).toEqual({ status: "legacy" });
});

async function activeTeamBoard(db: Firestore, teamId: string, id: string) {
  const board = refs(db, teamId, id);
  const entries = [entry(player), entry(teammate, 2)];
  await assertSucceeds(setDoc(board.build, begin(id, "team", entries)));
  await prepareFullAudience(board, id, entries, "team");
  await assertSucceeds(activate(db, teamId, id, "team", entries.length));
  return board;
}

async function readTeam(board: ReturnType<typeof refs>) {
  const snapshot = await getDocFromServer(board.team);
  return teamSchema.parse(
    timestampFields(snapshot.data(), ["createdAt", "updatedAt"]),
  );
}

it("narrows visibility only with an atomic withdrawal and preserves the historical receipt", async () => {
  const db = dbFor(coach);
  const id = "team-before-privacy-change";
  const board = await activeTeamBoard(db, privacyTeam, id);
  const viewer = dbFor(player);
  const viewerRefs = refs(viewer, privacyTeam, id);
  const store = createRankingPublicationStore(db, privacyTeam);
  const expected = await readTeam(board);
  await assertSucceeds(getDocFromServer(viewerRefs.audience("team")));
  await assertFails(
    updateDoc(board.team, {
      rankingVisibility: "ownOnly",
      updatedAt: serverTimestamp(),
    }),
  );
  await assertFails(setDoc(board.state, unpublishedRankingState));
  await assertFails(
    createRankingPublicationStore(viewer, privacyTeam).changeSettings(
      { kind: "visibility", visibility: "ownOnly" },
      expected,
    ),
  );
  await store.changeSettings(
    { kind: "visibility", visibility: "ownOnly" },
    expected,
  );
  await assertFails(getDocFromServer(viewerRefs.audience("team")));
  expect((await readTeam(board)).rankingVisibility).toBe("ownOnly");
  expect((await readTeam(board)).activePolicyId).toBe(id);
  expect((await getDocFromServer(board.pub)).exists()).toBe(true);
  expect(await store.latestReceipt(season)).toBeNull();
  await expect(
    store.changeSettings({ kind: "visibility", visibility: "team" }, expected),
  ).rejects.toMatchObject({ code: "conflict" });
});

it("revocation clears a shared snapshot and invalidates a previously prepared replacement", async () => {
  const db = dbFor(coach);
  const id = "team-before-revocation";
  const board = await activeTeamBoard(db, revocationTeam, id);
  const next = "team-prepared-before-revocation";
  const prepared = refs(db, revocationTeam, next);
  const time: unknown = (await getDocFromServer(board.team)).get("updatedAt");
  if (!(time instanceof Timestamp))
    throw new Error("The team audit time was unavailable.");
  const replacementRows = [entry(player), entry(teammate, 2)];
  await assertSucceeds(
    setDoc(prepared.build, begin(next, "team", replacementRows, time)),
  );
  await prepareFullAudience(prepared, next, replacementRows, "team");

  function revoke(clearRanking: boolean) {
    const batch = writeBatch(db);
    batch.update(doc(board.team, "members", teammate), {
      status: "revoked",
      revokedAt: serverTimestamp(),
      revokedBy: coach,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(board.team, "roster", teammate), {
      active: false,
      updatedAt: serverTimestamp(),
    });
    if (clearRanking) {
      batch.update(board.team, { updatedAt: serverTimestamp() });
      batch.set(board.state, unpublishedRankingState);
    }
    return batch.commit();
  }

  const viewer = dbFor(player);
  const revokedViewer = dbFor(teammate);
  const viewerRefs = refs(viewer, revocationTeam, id);
  await assertSucceeds(getDocFromServer(viewerRefs.audience("team")));
  await assertFails(revoke(false));
  await assertSucceeds(revoke(true));
  await assertFails(getDocFromServer(viewerRefs.audience("team")));
  await assertFails(
    getDocFromServer(refs(revokedViewer, revocationTeam, id).state),
  );
  expect(
    await createRankingPublicationStore(
      viewer,
      revocationTeam,
    ).loadPlayerRanking(season, player),
  ).toEqual({ status: "unpublished" });
  await assertFails(
    createRankingPublicationStore(
      revokedViewer,
      revocationTeam,
    ).loadPlayerRanking(season, teammate),
  );
  await assertFails(activate(db, revocationTeam, next, "team", 2, 2));
});

it("switches to the next season only with both pointers cleared", async () => {
  const db = dbFor(coach);
  const id = "team-before-season-switch";
  const board = await activeTeamBoard(db, seasonTeam, id);
  const viewer = dbFor(player);
  const viewerRefs = refs(viewer, seasonTeam, id);
  const store = createRankingPublicationStore(db, seasonTeam);
  const expected = await readTeam(board);
  expect(await store.nextSeason("2026-11-30")).toMatchObject({
    id: nextSeason,
  });
  await assertSucceeds(getDocFromServer(viewerRefs.audience("team")));

  const partial = writeBatch(db);
  partial.update(board.team, {
    activeSeasonId: nextSeason,
    updatedAt: serverTimestamp(),
  });
  partial.set(
    doc(board.team, "rankingState", nextSeason),
    unpublishedRankingState,
  );
  await assertFails(partial.commit());
  await store.changeSettings(
    { kind: "season", seasonId: nextSeason },
    expected,
  );
  expect(
    (await getDocFromServer(doc(board.team, "seasons", season))).get("status"),
  ).toBe("archived");
  await assertFails(getDocFromServer(viewerRefs.state));
  await assertFails(getDocFromServer(viewerRefs.audience("team")));
  expect((await getDocFromServer(board.pub)).exists()).toBe(true);
  expect(
    await createRankingPublicationStore(viewer, seasonTeam).loadPlayerRanking(
      nextSeason,
      player,
    ),
  ).toEqual({ status: "unpublished" });

  const obsolete = writeBatch(db);
  obsolete.update(board.team, {
    activeSeasonId: season,
    updatedAt: serverTimestamp(),
  });
  obsolete.set(board.state, unpublishedRankingState);
  obsolete.set(
    doc(board.team, "rankingState", nextSeason),
    unpublishedRankingState,
  );
  await assertFails(obsolete.commit());
});
