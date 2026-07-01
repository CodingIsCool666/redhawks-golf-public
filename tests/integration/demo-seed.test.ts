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
import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  limit,
  query,
} from "firebase/firestore";
import { expect, it } from "vitest";
import { z } from "zod";
import { createAuthService } from "../../src/infrastructure/firebase/authService";
import { initializeDemoClient } from "../../src/infrastructure/firebase/firebaseClient";
import { createDrillLibrary } from "../../src/infrastructure/firebase/drillLibrary";

it("seeds repeatable verified accounts and preserves revised fictional drills", async () => {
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
    const library = createDrillLibrary(db, "demo-team");
    const original = await library.getVersion("sample-short-putts-v1");
    if (!original || original.measurementType !== "successCount")
      throw new Error("The fictional putting protocol was unavailable.");
    expect(original).toMatchObject({ versionNumber: 1, targetSuccesses: 18 });
    const revision = await library.saveVersion({
      uid: coach.user.uid,
      drillId: "sample-short-putts",
      versionId: "sample-short-putts-test-v2",
      expectedVersionId: "sample-short-putts-v1",
      protocol: {
        title: original.title,
        category: original.category,
        setup: original.setup,
        instructions: original.instructions,
        estimatedMinutes: original.estimatedMinutes,
        measurementType: original.measurementType,
        attemptsRequired: original.attemptsRequired,
        targetSuccesses: 17,
        targetStrokes: null,
      },
    });
    await executeSeed(process.execPath, [script], {
      env: { ...env, REDHAWKS_DEMO_PASSWORD: randomUUID() },
    });
    expect(
      (await library.getDrill("sample-short-putts"))?.currentVersionId,
    ).toBe("sample-short-putts-test-v2");
    expect(await library.getVersion("sample-short-putts-v1")).toEqual(original);
    expect(await library.getVersion("sample-short-putts-test-v2")).toEqual(
      revision,
    );
    expect(
      (
        await getDocsFromServer(
          query(collection(db, "teams/demo-team/drills"), limit(10)),
        )
      ).size,
    ).toBe(6);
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
