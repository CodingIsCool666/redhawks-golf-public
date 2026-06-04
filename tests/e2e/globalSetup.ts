import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, serverTimestamp, writeBatch } from "firebase/firestore";
import { emptyQuickCounts, scoreOnlyDetail } from "../../src/domain/golf/round";
import type {
  PracticeDetail,
  ShortGameCard,
} from "../../src/domain/golf/round";
import { firestoreScorecard } from "../../src/infrastructure/firebase/golfConverters";
import { fixtureDetailed, fixtureSnapshot, practiceId } from "../fixtures/golf";
import { seedRankingFixture } from "./rankingFixture";

export default async function setup() {
  if (
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099" ||
    process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080"
  ) {
    throw new Error("Run browser tests through npm run test:e2e.");
  }
  const password = randomUUID();
  const script = fileURLToPath(
    new URL("../../scripts/seed-emulator.mjs", import.meta.url),
  );
  await promisify(execFile)(process.execPath, [script], {
    env: { ...process.env, REDHAWKS_DEMO_PASSWORD: password },
  });
  const entrant = await fetch(
    "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-redhawks-golf/accounts:batchCreate",
    {
      method: "POST",
      headers: {
        authorization: "Bearer owner",
        "content-type": "application/json",
      },
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      body: JSON.stringify({
        allowOverwrite: false,
        sanityCheck: true,
        users: [
          {
            localId: "demo-entrant",
            email: "entrant@example.test",
            displayName: "Sample Entrant",
            emailVerified: true,
            rawPassword: password,
          },
        ],
      }),
    },
  );
  const account: { error?: unknown[] } = await entrant.json();
  if (!entrant.ok || account.error?.length)
    throw new Error("The emulator could not create the second player fixture.");
  const environment = await initializeTestEnvironment({
    projectId: "demo-redhawks-golf",
    firestore: { host: "127.0.0.1", port: 8080 },
  });
  try {
    await environment.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      const team = doc(db, "teams", "demo-team");
      const batch = writeBatch(db);
      const audit = {
        schemaVersion: 1,
        createdBy: "demo-coach",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      for (const [uid, displayName, group] of [
        ["demo-player", "Sample Player", "varsity"],
        ["demo-entrant", "Sample Entrant", "jv"],
      ] as const) {
        batch.set(doc(team, "members", uid), {
          ...audit,
          uid,
          group,
          role: "player",
          status: "active",
          approvedBy: "demo-coach",
          joinedAt: serverTimestamp(),
          revokedAt: null,
          revokedBy: null,
        });
        batch.set(doc(team, "roster", uid), {
          ...audit,
          uid,
          group,
          displayName,
          active: true,
        });
      }
      const samples = [
        ["2026-09-20", 90],
        ["2026-10-05", 88],
        ["2026-10-25", 86],
        ["2026-11-01", 84],
        ["2026-11-07", 81],
        ["2026-11-12", 80],
        ["2026-11-18", 78],
        ["2026-11-23", 76],
        ["2026-11-27", 79],
        ["2026-11-29", 75],
        ["2026-11-29", 39],
        ["2026-11-21", 85, "demo-entrant"],
        ["2026-11-24", 90, "demo-entrant"],
      ] as const;
      for (const [
        index,
        [playedOn, grossScore, uid = "demo-player"],
      ] of samples.entries()) {
        const shortGame: ShortGameCard | undefined =
          grossScore === 76
            ? {
                h01: {
                  upAndDown: false,
                  proximityFeet: 0,
                  strokesInside160: 4,
                },
                h02: {
                  upAndDown: true,
                  proximityFeet: 30,
                  strokesInside160: 3,
                },
              }
            : grossScore === 75
              ? {
                  h04: {
                    upAndDown: true,
                    proximityFeet: 12,
                    strokesInside160: 2,
                  },
                }
              : undefined;
        const detail: PracticeDetail =
          grossScore === 76
            ? fixtureDetailed()
            : grossScore === 85
              ? {
                  mode: "quick",
                  reportedGross: grossScore,
                  counts: {
                    ...emptyQuickCounts,
                    firHits: 2,
                    firOpportunities: 4,
                    girHits: 2,
                    girRecordedHoles: 4,
                  },
                }
              : scoreOnlyDetail(grossScore);
        const courseSnapshot = fixtureSnapshot(
          grossScore === 39 ? "back9" : "full18",
        );
        batch.set(doc(team, "rounds", practiceId(index + 100)), {
          ...audit,
          createdBy: uid,
          seasonId: "fall-2026",
          playerId: uid,
          recordState: "active",
          kind: "practice",
          playedOn,
          courseSnapshot,
          eventId: null,
          eventRoundId: null,
          eventSequence: null,
          groupAtPlay: null,
          lastCorrectionId: null,
          result: {
            outcome: "completed",
            grossScore,
            source: "player",
            confirmedAt: null,
            confirmedBy: null,
            externalKey: null,
          },
          detail: firestoreScorecard(
            { ...detail, ...(shortGame ? { shortGame } : {}) },
            courseSnapshot.holeNumbers,
          ),
          resultRevision: 1,
          detailRevision: 1,
          detailUpdatedBy: uid,
          resultUpdatedAt: serverTimestamp(),
          detailUpdatedAt: serverTimestamp(),
        });
      }
      seedRankingFixture(batch, team);
      await batch.commit();
    });
  } finally {
    await environment.cleanup();
  }
  process.env.REDHAWKS_E2E_PASSWORD = password;
}
