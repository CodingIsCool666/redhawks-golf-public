import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { deleteApp } from "firebase/app";
import { signInWithEmailAndPassword, signOut } from "firebase/auth";
import { doc, getDocFromServer } from "firebase/firestore";
import { expect, it } from "vitest";
import { initializeDemoClient } from "../../src/infrastructure/firebase/demoClient";

it("seeds repeatable verified Auth fixtures while Firestore stays closed", async () => {
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099") {
    throw new Error("Run this test through npm run test:integration.");
  }

  const script = fileURLToPath(
    new URL("../../scripts/seed-emulator.mjs", import.meta.url),
  );
  const password = randomUUID();
  const executeSeed = promisify(execFile);
  const env = { ...process.env, REDHAWKS_DEMO_PASSWORD: password };
  await executeSeed(process.execPath, [script], { env });
  await executeSeed(process.execPath, [script], {
    env: { ...env, REDHAWKS_DEMO_PASSWORD: randomUUID() },
  });

  const { app, auth, db } = initializeDemoClient({
    VITE_FIREBASE_MODE: "emulator",
    VITE_FIREBASE_PROJECT_ID: "demo-redhawks-golf",
  });
  try {
    const coach = await signInWithEmailAndPassword(
      auth,
      "coach@example.test",
      password,
    );
    expect(coach.user.uid).toBe("demo-coach");
    expect(coach.user.emailVerified).toBe(true);
    await signOut(auth);

    const player = await signInWithEmailAndPassword(
      auth,
      "player@example.test",
      password,
    );
    expect(player.user.uid).toBe("demo-player");
    expect(player.user.emailVerified).toBe(true);
    await expect(
      getDocFromServer(doc(db, "teams/demo-team")),
    ).rejects.toMatchObject({
      code: "permission-denied",
    });
  } finally {
    await deleteApp(app);
  }
});
