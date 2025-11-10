import { readFile } from "node:fs/promises";
import {
  assertFails,
  initializeTestEnvironment,
} from "@firebase/rules-unit-testing";
import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { afterAll, beforeAll, describe, it } from "vitest";

let environment: RulesTestEnvironment | undefined;

beforeAll(async () => {
  if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080") {
    throw new Error("Run these tests through npm run test:rules.");
  }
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
    await setDoc(doc(context.firestore(), "teams/demo-team"), {
      name: "Demo team",
    });
  });
});

afterAll(async () => environment?.cleanup());

describe("M0 Firestore deny-by-default Rules", () => {
  it("denies signed-out gets, lists and creates", async () => {
    if (!environment) throw new Error("Rules test setup failed.");
    const db = environment.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, "teams/demo-team")));
    await assertFails(getDocs(collection(db, "teams")));
    await assertFails(
      setDoc(doc(db, "teams/new-team"), { name: "Another demo team" }),
    );
  });

  it("denies a verified account direct team reads and membership writes", async () => {
    if (!environment) throw new Error("Rules test setup failed.");
    const db = environment
      .authenticatedContext("demo-player", { email_verified: true })
      .firestore();
    await assertFails(getDoc(doc(db, "teams/demo-team")));
    await assertFails(getDocs(collection(db, "teams/demo-team/members")));
    await assertFails(
      setDoc(doc(db, "teams/demo-team/members/demo-player"), {
        role: "player",
      }),
    );
    await assertFails(
      updateDoc(doc(db, "teams/demo-team"), { name: "Changed team" }),
    );
  });
});
