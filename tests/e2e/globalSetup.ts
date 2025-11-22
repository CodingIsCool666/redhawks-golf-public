import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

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
  process.env.REDHAWKS_E2E_PASSWORD = password;
}
