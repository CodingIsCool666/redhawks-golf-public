import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, serverTimestamp, writeBatch } from "firebase/firestore";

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
      await batch.commit();
    });
  } finally {
    await environment.cleanup();
  }
  process.env.REDHAWKS_E2E_PASSWORD = password;
}
