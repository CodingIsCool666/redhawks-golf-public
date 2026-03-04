import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { deleteApp } from "firebase/app";
import { signInWithEmailAndPassword } from "firebase/auth";
import { publishDrillAssignment } from "../../src/application/golf/assignments";
import { initializeDemoClient } from "../../src/infrastructure/firebase/demoClient";
import { createDrillAssignments } from "../../src/infrastructure/firebase/drillAssignments";

async function signInCoach(page: Page, route: string, password: string) {
  await page.goto(route);
  await page.getByLabel("Email", { exact: true }).fill("coach@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("coach publishes a drill to selected players and manages the assignment", async ({
  page,
}, testInfo) => {
  const password = process.env.REDHAWKS_E2E_PASSWORD;
  if (!password)
    throw new Error("The emulator fixture password was not initialized.");
  const phone = testInfo.project.name === "assignment-webkit";
  const drill = phone ? "Up-and-down test" : "Three-foot putting circle";
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signInCoach(page, "/coach/practice", password);
  await expect(
    page.getByRole("heading", { name: "Drill library" }),
  ).toBeVisible();
  if (!phone) {
    await page.getByRole("link", { name: "Assignments", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "No assignments this season" }),
    ).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("assignment-empty.png"),
      fullPage: true,
    });
    await page.getByRole("link", { name: "Browse drills" }).click();
  }
  await page.getByRole("button", { name: new RegExp(drill) }).click();
  await page.getByRole("link", { name: "Assign drill", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Assign drill", exact: true }),
  ).toBeFocused();
  await expect(page.getByRole("heading", { name: drill })).toBeVisible();

  const selected = page.getByRole("checkbox", { name: /Sample Player/ });
  const partner = page.getByRole("checkbox", { name: /Sample Entrant/ });
  if (phone) await page.setViewportSize({ width: 320, height: 670 });
  await page.getByLabel("Required sessions").fill("3");
  await page
    .getByLabel(phone ? "Maximum strokes" : "Target successes")
    .fill(phone ? "21" : "16");
  await page.getByLabel("Start date").fill("2026-12-02");
  await page.getByLabel("Due date (optional)").fill("2026-12-01");
  await selected.check();
  await partner.check();
  await page.getByRole("button", { name: "Publish assignment" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Choose a due date on or after the start date.",
  );
  await expect(page.getByLabel("Due date (optional)")).toBeFocused();
  await page.getByLabel("Due date (optional)").fill("2026-12-08");
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("assignment-editor.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Publish assignment" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Assignment published." }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: drill, exact: true }),
  ).toBeFocused();
  await expect(
    page.getByText(phone ? "21 strokes or fewer" : "16 of 20", { exact: true }),
  ).toBeVisible();
  const roster = page.getByRole("region", { name: "Assigned players" });
  await expect(roster.getByRole("listitem")).toHaveCount(2);
  await expect(
    roster.getByText("Sample Player", { exact: true }),
  ).toBeVisible();
  await expect(
    roster.getByText("Sample Entrant", { exact: true }),
  ).toBeVisible();
  await page.getByText("Assigned protocol", { exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Instructions and scoring" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("assignment-detail.png"),
    fullPage: true,
  });

  const cancelPlayer = page.getByRole("button", {
    name: "Cancel for Sample Entrant",
  });
  await cancelPlayer.click();
  await expect(
    page.getByRole("heading", { name: "Cancel for Sample Entrant?" }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Keep assignment" }).click();
  await expect(cancelPlayer).toBeFocused();
  await cancelPlayer.click();
  await page.getByRole("button", { name: "Confirm cancellation" }).click();
  await expect(roster.getByText("Cancelled", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Close assignment", exact: true })
    .click();
  await page.getByRole("button", { name: "Confirm close" }).click();
  await expect(page.getByText("Closed", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cancel for Sample Player" }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Assignments", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Assignments", exact: true }),
  ).toBeVisible();
  const saved = page.getByRole("link", {
    name: new RegExp(`${drill}.*3 sessions.*Closed`),
  });
  await expect(saved).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("assignment-directory.png"),
    fullPage: true,
  });
  await saved.click();
  await expect(roster.getByText("Cancelled", { exact: true })).toBeVisible();
});

test("an unfinished assignment can be recovered from a fresh coach session", async ({
  page,
}, testInfo) => {
  const password = process.env.REDHAWKS_E2E_PASSWORD;
  if (
    !password ||
    process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080" ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099"
  )
    throw new Error("Run the recovery fixture in the local emulators.");
  const { app, auth, db } = initializeDemoClient({
    VITE_FIREBASE_MODE: "emulator",
    VITE_FIREBASE_PROJECT_ID: "demo-redhawks-golf",
  });
  const id = randomUUID();
  const title = "Lag putting ladder";
  try {
    const { user } = await signInWithEmailAndPassword(
      auth,
      "coach@example.test",
      password,
    );
    const repository = createDrillAssignments(db, "demo-team");
    await repository.beginPreparation({
      uid: user.uid,
      id,
      terms: {
        seasonId: "fall-2026",
        drillId: "sample-lag-ladder",
        versionId: "sample-lag-ladder-v1",
        title,
        requiredSessions: 1,
        startsOn: "2026-12-01",
        dueOn: null,
        targetSuccesses: null,
        targetStrokes: null,
      },
      playerIds: ["demo-player", "demo-entrant"],
    });
    expect(await repository.advancePreparation(user.uid, id)).toMatchObject({
      status: "preparing",
      ready: 2,
    });
  } finally {
    await deleteApp(app);
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signInCoach(page, "/coach/practice/assignments", password);
  const preparation = page.getByRole("region", { name: title });
  await expect(preparation.getByText("2 of 2 players prepared.")).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("assignment-preparation.png"),
    fullPage: true,
  });
  if (testInfo.project.name === "assignment-webkit") {
    await preparation
      .getByRole("button", { name: "Discard preparation" })
      .click();
    await expect(
      preparation.getByRole("heading", { name: "Discard this preparation?" }),
    ).toBeFocused();
    await preparation.getByRole("button", { name: "Confirm discard" }).click();
    await expect(preparation).toHaveCount(0);
  } else {
    await preparation
      .getByRole("button", { name: "Resume assignment" })
      .click();
    await expect(
      page.getByRole("status").filter({ hasText: "Assignment published." }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: title, exact: true }),
    ).toBeVisible();
    await expect(page.getByText("No target", { exact: true })).toBeVisible();
  }
});

test("a player logs a measured session, corrects it and removes it from history", async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  const password = process.env.REDHAWKS_E2E_PASSWORD;
  if (
    !password ||
    process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080" ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099"
  )
    throw new Error("Run the player practice fixture in the local emulators.");
  const phone = testInfo.project.name === "assignment-webkit";
  const drillId = phone ? "sample-up-and-down" : "sample-short-putts";
  const title = phone ? "Up-and-down test" : "Three-foot putting circle";
  const scoreLabel = phone ? "Total strokes" : "Successes out of 20";
  const { app, auth, db } = initializeDemoClient({
    VITE_FIREBASE_MODE: "emulator",
    VITE_FIREBASE_PROJECT_ID: "demo-redhawks-golf",
  });
  const id = randomUUID();
  try {
    const { user } = await signInWithEmailAndPassword(
      auth,
      "coach@example.test",
      password,
    );
    const assignments = createDrillAssignments(db, "demo-team");
    await assignments.beginPreparation({
      uid: user.uid,
      id,
      terms: {
        seasonId: "fall-2026",
        drillId,
        versionId: drillId + "-v1",
        title,
        requiredSessions: 2,
        startsOn: "2026-10-01",
        dueOn: "2026-11-20",
        targetSuccesses: phone ? null : 17,
        targetStrokes: phone ? 23 : null,
      },
      playerIds: ["demo-player"],
    });
    await publishDrillAssignment(assignments, user.uid, id, () => undefined);
  } finally {
    await deleteApp(app);
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  if (phone) await page.setViewportSize({ width: 320, height: 670 });
  await page.goto("/player/practice");
  await page.getByLabel("Email", { exact: true }).fill("player@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: "Practice", exact: true }),
  ).toBeVisible();
  const inbox = page.getByRole("region", { name: "My assignments" });
  await expect(
    inbox.getByRole("link", {
      name: new RegExp(`${title}.*2 sessions.*Active`),
    }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("player-practice-inbox.png"),
    fullPage: true,
  });
  await inbox
    .getByRole("link", { name: new RegExp(`${title}.*2 sessions.*Active`) })
    .click();
  await expect(
    page.getByRole("heading", { name: title, exact: true }),
  ).toBeFocused();
  await expect(
    page.getByText(phone ? "23 strokes or fewer" : "17 of 20", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Assigned players", { exact: true })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Log session", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Log session", exact: true }),
  ).toBeFocused();
  if (phone)
    await expect(
      page.getByRole("navigation", { name: "Player workspace" }),
    ).toBeHidden();
  await page.getByLabel(scoreLabel).fill(phone ? "24" : "0");
  await page.getByLabel("Date played").fill("2026-11-22");
  await page.getByText("Notes (optional)", { exact: true }).click();
  await page
    .getByLabel("Session notes", { exact: true })
    .fill("Kept the setup consistent.");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("player-practice-editor.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Save session", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Session saved." }),
  ).toBeVisible();
  if (phone)
    await expect(
      page.getByRole("navigation", { name: "Player workspace" }),
    ).toBeVisible();
  await expect(
    page.getByText(phone ? "24 strokes" : "0 of 20", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Edit session", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Edit session", exact: true }),
  ).toBeFocused();
  await page.getByLabel(scoreLabel).fill(phone ? "22" : "4");
  await page.getByRole("button", { name: "Save session", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Session updated." }),
  ).toBeVisible();
  await expect(
    page.getByText(phone ? "22 strokes" : "4 of 20", { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("player-practice-session.png"),
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Remove session", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Remove this session?" }),
  ).toBeFocused();
  await page
    .getByRole("button", { name: "Confirm removal", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Session removed." }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(title) })).toHaveCount(
    0,
  );
  await page.getByRole("link", { name: "Drill library", exact: true }).click();
  await page.getByRole("link", { name: /Lag putting ladder/ }).click();
  await page.getByRole("button", { name: "Log session", exact: true }).click();
  await page.getByLabel("Successes out of 15").fill("11");
  await page.getByLabel("Date played").fill("2026-11-22");
  await page.getByRole("button", { name: "Save session", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Session saved." }),
  ).toBeVisible();
  await expect(page.getByText("11 of 15", { exact: true })).toBeVisible();
});
