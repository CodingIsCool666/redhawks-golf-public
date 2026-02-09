import { randomBytes } from "node:crypto";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, runTransaction, serverTimestamp } from "firebase/firestore";
import sampleDrills from "./fixtures/sample-drills.json" with { type: "json" };

const projectId = "demo-redhawks-golf";
const authOrigin = "http://127.0.0.1:9099";
const accountsPath =
  "/identitytoolkit.googleapis.com/v1/projects/" + projectId + "/accounts:";
const fixtures = [
  {
    localId: "demo-coach",
    email: "coach@example.test",
    displayName: "Sample Coach",
  },
  {
    localId: "demo-player",
    email: "player@example.test",
    displayName: "Sample Player",
  },
];

async function emulatorRequest(path, options) {
  const response = await fetch(authOrigin + path, {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok)
    throw new Error("The Auth emulator returned HTTP " + response.status + ".");
  return response.json();
}

function accountRequest(operation, body) {
  return emulatorRequest(accountsPath + operation, {
    method: "POST",
    headers: {
      authorization: "Bearer owner",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

async function seed() {
  await emulatorRequest("/emulator/v1/projects/" + projectId + "/config");
  const lookup = await accountRequest("lookup", {
    localId: fixtures.map(({ localId }) => localId),
  });
  const existingUsers = lookup.users ?? [];
  const missing = fixtures.filter((fixture) => {
    const existing = existingUsers.find(
      (user) => user.localId === fixture.localId,
    );
    if (
      existing &&
      (existing.email !== fixture.email || existing.emailVerified !== true)
    ) {
      throw new Error(
        "A demo account conflicts with the seed fixture. Use a fresh emulator session.",
      );
    }
    return !existing;
  });

  if (missing.length > 0) {
    const rawPassword =
      process.env.REDHAWKS_DEMO_PASSWORD ??
      randomBytes(18).toString("base64url");
    if (rawPassword.length < 8)
      throw new Error("Use a demo password with at least eight characters.");

    const result = await accountRequest("batchCreate", {
      allowOverwrite: false,
      sanityCheck: true,
      users: missing.map((fixture) => ({
        ...fixture,
        emailVerified: true,
        rawPassword,
      })),
    });
    if (result.error?.length)
      throw new Error("The emulator could not create all demo accounts.");
  }

  await seedTeam();
  process.stdout.write(
    "Verified Auth, team and drill fixtures ready for " + projectId + ".\n",
  );
  process.stdout.write(fixtures.map(({ email }) => email).join("\n") + "\n");
}

async function seedTeam() {
  // This fixture context can reach only the explicitly selected Firestore emulator.
  const environment = await initializeTestEnvironment({
    projectId,
    firestore: { host: "127.0.0.1", port: 8080 },
  });
  const coachUid = "demo-coach";
  try {
    await environment.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      const team = doc(db, "teams", "demo-team");
      const season = doc(team, "seasons", "fall-2026");
      const coach = doc(team, "members", coachUid);
      await runTransaction(db, async (transaction) => {
        const existing = await Promise.all(
          [team, season, coach].map((ref) => transaction.get(ref)),
        );
        if (existing.every((snapshot) => snapshot.exists())) return;
        if (existing.some((snapshot) => snapshot.exists())) {
          throw new Error(
            "The team seed is incomplete. Start a fresh emulator session.",
          );
        }

        const audit = {
          schemaVersion: 1,
          createdBy: coachUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        transaction.set(team, {
          ...audit,
          name: "Redhawks Golf",
          timezone: "America/Chicago",
          activeSeasonId: season.id,
          rankingVisibility: "coachOnly",
          activePolicyId: null,
        });
        transaction.set(season, {
          ...audit,
          name: "Fall 2026",
          startsOn: "2026-08-15",
          endsOn: "2026-12-18",
          status: "active",
        });
        transaction.set(coach, {
          ...audit,
          uid: coachUid,
          group: "unassigned",
          role: "coach",
          status: "active",
          joinedAt: serverTimestamp(),
          approvedBy: coachUid,
          revokedAt: null,
          revokedBy: null,
        });
      });
      await runTransaction(db, async (transaction) => {
        const samples = await Promise.all(
          sampleDrills.map(async ({ id, protocol }) => {
            const drill = doc(team, "drills", id);
            const version = doc(team, "drillVersions", id + "-v1");
            const [root, original] = await Promise.all([
              transaction.get(drill),
              transaction.get(version),
            ]);
            if (root.exists() !== original.exists())
              throw new Error(
                "A fictional drill is missing its original record.",
              );
            return { drill, version, protocol, exists: root.exists() };
          }),
        );
        const audit = {
          schemaVersion: 1,
          createdBy: coachUid,
          createdAt: serverTimestamp(),
        };
        for (const { drill, version, protocol, exists } of samples) {
          if (exists) continue;
          transaction.set(drill, {
            ...audit,
            updatedAt: serverTimestamp(),
            title: protocol.title,
            category: protocol.category,
            active: true,
            currentVersionId: version.id,
          });
          transaction.set(version, {
            ...audit,
            ...protocol,
            drillId: drill.id,
            versionNumber: 1,
          });
        }
      });
    });
  } finally {
    await environment.cleanup();
  }
}

try {
  await seed();
} catch (error) {
  process.stderr.write(
    "Seed failed. Start the local Auth emulator with npm run emulators. " +
      (error instanceof Error ? error.message : "Unexpected error.") +
      "\n",
  );
  process.exitCode = 1;
}
