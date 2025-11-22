import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { deleteApp } from "firebase/app";
import {
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import { doc, getDocFromServer } from "firebase/firestore";
import { expect, it } from "vitest";
import { z } from "zod";
import { createAuthService } from "../../src/infrastructure/firebase/authService";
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

it("uses the Auth emulator's reset email and changes only the intended account password", async () => {
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099") {
    throw new Error("Run this test through npm run test:integration.");
  }
  const email = "reset-" + randomUUID() + "@example.test";
  const original = randomUUID();
  const updated = randomUUID();
  const { app, auth } = initializeDemoClient({
    VITE_FIREBASE_MODE: "emulator",
    VITE_FIREBASE_PROJECT_ID: "demo-redhawks-golf",
  });
  try {
    const account = await createUserWithEmailAndPassword(auth, email, original);
    await signOut(auth);
    await createAuthService(auth).resetPassword(
      "unregistered-" + randomUUID() + "@example.test",
    );
    await createAuthService(auth).resetPassword(email);
    const response = await fetch(
      "http://127.0.0.1:9099/emulator/v1/projects/demo-redhawks-golf/oobCodes",
    );
    expect(response.ok).toBe(true);
    const schema = z.object({
      oobCodes: z.array(
        z.object({
          email: z.string(),
          oobCode: z.string(),
          requestType: z.string(),
        }),
      ),
    });
    const reset = schema
      .parse(await response.json())
      .oobCodes.find(
        (item) => item.email === email && item.requestType === "PASSWORD_RESET",
      );
    if (!reset)
      throw new Error("The emulator did not produce a password reset email.");
    await confirmPasswordReset(auth, reset.oobCode, updated);
    await expect(
      signInWithEmailAndPassword(auth, email, original),
    ).rejects.toBeTruthy();
    const signedIn = await signInWithEmailAndPassword(auth, email, updated);
    expect(signedIn.user.uid).toBe(account.user.uid);
  } finally {
    await deleteApp(app);
  }
});
