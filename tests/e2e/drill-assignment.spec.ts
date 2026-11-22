import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { deleteApp } from "firebase/app";
import { signInWithEmailAndPassword } from "firebase/auth";
import { publishDrillAssignment } from "../../src/application/golf/assignments";
import { initializeDemoClient } from "../../src/infrastructure/firebase/firebaseClient";
import { createDrillAssignments } from "../../src/infrastructure/firebase/drillAssignments";

async function signIn(
  page: Page,
  route: string,
  email: string,
  password: string,
) {
  await page.goto(route);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

function signInCoach(page: Page, route: string, password: string) {
  return signIn(page, route, "coach@example.test", password);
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
  await page.getByRole("link", { name: "Tour stats" }).click();
  await expect(
    page.getByRole("row", { name: "10 ft 39.5% 60.5%" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Putting drills" })).toHaveCount(
    0,
  );
  await page.getByRole("link", { name: "Drill library", exact: true }).click();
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
  await expect(roster.getByRole("rowheader")).toHaveCount(2);
  await expect(
    roster.getByText("0 of 2 active players complete"),
  ).toBeVisible();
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
  await expect(
    roster.getByText("0 of 1 active players complete"),
  ).toBeVisible();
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
    await expect(
      page.getByRole("definition").filter({ hasText: /^No target$/ }),
    ).toBeVisible();
    // This shared fixture must be voluntary again for the next player's session.
    await page
      .getByRole("button", { name: "Close assignment", exact: true })
      .click();
    await page.getByRole("button", { name: "Confirm close" }).click();
    await expect(page.getByText("Closed", { exact: true })).toBeVisible();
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
  // Keep the existing Nov 20 deadline and late-session fixture in this week.
  await page.clock.setFixedTime(new Date("2026-11-22T20:00:00Z"));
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
  await page.goto("/player/home");
  await page.getByLabel("Email", { exact: true }).fill("player@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  const openPractice = page.getByRole("link", { name: "Open practice" });
  await expect(openPractice).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Practice", exact: true })
      .getByText(title, { exact: true }),
  ).toBeVisible();
  await openPractice.click();
  await expect(
    page.getByRole("heading", { name: "Practice", exact: true }),
  ).toBeVisible();
  const inbox = page.getByRole("region", { name: "My assignments" });
  await page.getByRole("link", { name: "Tour stats" }).click();
  await page.getByRole("link", { name: "Putting drills" }).click();
  await expect(page.getByLabel("Search drills")).toHaveValue("Putting");
  await page.getByRole("link", { name: "Assignments", exact: true }).click();
  const coachAssignments = inbox.getByRole("region", {
    name: "From your coach",
  });
  const assignedDrill = coachAssignments.getByRole("link", {
    name: new RegExp(title),
  });
  await expect(assignedDrill).toBeVisible();
  await expect(assignedDrill).toHaveAccessibleName(/0 of 2 on-time sessions/);
  await expect(assignedDrill.getByText("2", { exact: true })).toBeVisible();
  const estimate = phone ? "20 min" : "10 min";
  await expect(
    assignedDrill.getByText(estimate, { exact: true }),
  ).toBeVisible();
  await expect(
    assignedDrill.getByText(phone ? "23 strokes or fewer" : "17 of 20", {
      exact: true,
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
  const category = phone ? "Short game" : "Putting";
  await page
    .getByRole("region", { name: "Browse by skill" })
    .getByRole("link", { name: new RegExp("^" + category + " ") })
    .click();
  await expect(page.getByLabel("Search drills")).toHaveValue(category);
  await expect(
    page.getByRole("link", { name: title, exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: title, exact: true }).click();
  const shortcut = page.getByRole("link", {
    name: "Open assignment",
    exact: true,
  });
  await expect(shortcut).toHaveAttribute(
    "href",
    "/player/practice/assignments/" + id,
  );
  await expect(
    page.getByRole("button", { name: "Log voluntary session" }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("library-assignment-choice.png"),
    fullPage: true,
  });
  await shortcut.focus();
  await shortcut.press("Enter");
  await expect(
    page.getByRole("heading", { name: title, exact: true }),
  ).toBeFocused();
  await expect(page.getByText(estimate, { exact: true })).toBeVisible();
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
  const sessionDate = page.getByLabel("Date played");
  await sessionDate.fill("2026-11-20");
  await expect(sessionDate).toHaveAccessibleDescription(
    "Coach assignment · Due Nov 20",
  );
  await sessionDate.fill("2026-11-21");
  await expect(sessionDate).toHaveAccessibleDescription(/will count as late/);
  await sessionDate.fill("2026-11-19");
  await expect(sessionDate).toHaveAccessibleDescription(
    "Coach assignment · Due Nov 20",
  );
  await sessionDate.fill("2026-11-22");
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
  await expect(
    page.getByRole("status").filter({ hasText: "This session was late" }),
  ).toContainText("0 of 2 on time");
  if (phone)
    await expect(
      page.getByRole("navigation", { name: "Player workspace" }),
    ).toBeVisible();
  await expect(
    page.getByText(phone ? "24 strokes" : "0 of 20", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "View assignment" }),
  ).toHaveAttribute("href", "/player/practice/assignments/" + id);
  await page.getByRole("button", { name: "Edit session", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Edit session", exact: true }),
  ).toBeFocused();
  await page.getByLabel(scoreLabel).fill(phone ? "22" : "4");
  await expect(sessionDate).toHaveAccessibleDescription(/will count as late/);
  await sessionDate.fill("2026-11-20");
  await page.getByRole("button", { name: "Save session", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Session updated." }),
  ).toBeVisible();
  await expect(page.getByText("1 of 2 on time", { exact: true })).toBeVisible();
  await expect(page.getByText(/This session was late/)).toHaveCount(0);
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
  await page.getByRole("link", { name: "Assignments", exact: true }).click();
  await expect(assignedDrill).toHaveAccessibleName(/0 of 2 on-time sessions/);
  await expect(assignedDrill).not.toContainText("Season best");
  await page.getByRole("link", { name: "Drill library", exact: true }).click();
  const search = page.getByRole("searchbox", { name: "Search drills" });
  await search.fill("missing imaginary drill");
  await expect(page.getByText("No drills match your search.")).toBeVisible();
  await page.getByRole("button", { name: "Clear drill search" }).click();
  await expect(search).toBeFocused();
  await search.fill("PUTTING");
  await expect(page.getByRole("heading", { name: "Putting" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Short game" })).toHaveCount(
    0,
  );
  await search.fill("LaG Ladder");
  await expect(
    page.getByText("1 matching drill", { exact: true }),
  ).toBeVisible();
  if (phone) {
    const viewport = page.viewportSize();
    if (!viewport) throw new Error("The phone fixture requires a viewport.");
    await page.setViewportSize({ width: 206, height: 680 });
    const enlargedText = await page.addStyleTag({
      content: ":root { font-size: 125%; }",
    });
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
      )
      .toBe(0);
    await enlargedText.evaluate((style) => {
      style.parentNode?.removeChild(style);
    });
    await page.setViewportSize(viewport);
  }
  if (phone) await page.clock.setFixedTime(new Date("2026-11-23T20:00:00Z"));
  await page.getByRole("link", { name: /Lag putting ladder/ }).click();
  await page.getByRole("link", { name: "Drill library", exact: true }).click();
  await expect(search).toHaveValue("LaG Ladder");
  await page.getByRole("link", { name: /Lag putting ladder/ }).click();
  await expect(shortcut).toHaveCount(0);
  await page
    .getByRole("button", { name: "Log voluntary session", exact: true })
    .click();
  await expect(sessionDate).toHaveAccessibleDescription(
    /won’t count toward an assignment/,
  );
  await page.getByLabel("Successes out of 15").fill("11");
  await page
    .getByLabel("Date played")
    .fill(phone ? "2026-11-23" : "2026-11-22");
  await page.getByRole("button", { name: "Save session", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Session saved." }),
  ).toBeVisible();
  await expect(page.getByText("11 of 15", { exact: true })).toBeVisible();
  await expect(page.getByText(/Voluntary practice ·/)).toBeVisible();
  await expect(page.getByRole("link", { name: "View assignment" })).toHaveCount(
    0,
  );
  await page.getByRole("link", { name: "Sessions", exact: true }).click();
  await expect(
    page.getByRole("link", { name: /Lag putting ladder.*Voluntary.*11 of 15/ }),
  ).toBeVisible();
});

test("E07 tracks on-time completion, same-version scores and private assignment access", async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(100_000);
  const password = process.env.REDHAWKS_E2E_PASSWORD;
  if (!password)
    throw new Error("The emulator fixture password was not initialized.");
  const phone = testInfo.project.name === "assignment-webkit";
  const title = phone ? "Four-foot putting test" : "Five-foot putting test";
  const due = "2026-11-20";
  const playerContext = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    viewport: phone
      ? { width: 320, height: 670 }
      : { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const peerContext = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
  });
  try {
    const player = await playerContext.newPage();
    page.setDefaultTimeout(12_000);
    player.setDefaultTimeout(12_000);
    await page.bringToFront();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await signInCoach(page, "/coach/practice", password);
    await page.getByRole("button", { name: "New drill", exact: true }).click();
    await page.getByLabel("Drill name").fill(title);
    await page
      .getByLabel("Setup", { exact: true })
      .fill("Mark one spot on the practice green.");
    await page
      .getByLabel("Instructions and scoring")
      .fill("Hit eight putts from the spot. Count each make.");
    await page.getByLabel("Number of attempts").fill("8");
    await page.getByRole("button", { name: "Save drill", exact: true }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Version 1 saved." }),
    ).toBeVisible();

    await player.bringToFront();
    await signIn(
      player,
      "/player/practice/library",
      "player@example.test",
      password,
    );
    await player.getByRole("link", { name: new RegExp(title) }).click();
    async function enterSession(attempts: number, score: string, date: string) {
      await player
        .getByRole("button", {
          name: attempts === 8 ? "Log voluntary session" : "Log session",
          exact: true,
        })
        .click();
      await player.getByLabel(`Successes out of ${attempts}`).fill(score);
      await player.getByLabel("Date played").fill(date);
      await player
        .getByRole("button", { name: "Save session", exact: true })
        .click();
    }
    const saved = player
      .getByRole("status")
      .filter({ hasText: "Session saved." });
    await enterSession(8, "8", due);
    await expect(saved).toBeVisible();
    const earlierSession = new URL(player.url()).pathname;

    await page.bringToFront();
    await page
      .getByRole("button", { name: "New version", exact: true })
      .click();
    await page
      .getByLabel("Instructions and scoring")
      .fill("Hit ten putts from the spot. Count each make.");
    await page.getByLabel("Number of attempts").fill("10");
    await page.getByRole("button", { name: "Save new version" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Version 2 saved." }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Performance", exact: true }).click();
    await page
      .getByRole("button", { name: "Sample Player", exact: true })
      .click();
    await page
      .getByRole("navigation", { name: "Player profile views" })
      .getByRole("link", { name: "Practice", exact: true })
      .click();
    const practiceHistory = page.getByRole("region", {
      name: "Practice history",
    });
    const sessionsForDrill = practiceHistory
      .getByRole("listitem")
      .filter({ hasText: title });
    await expect(sessionsForDrill).toHaveCount(1);
    const coachPracticePath = new URL(page.url()).pathname;
    await expect(sessionsForDrill.first()).toContainText("Voluntary");
    await expect(sessionsForDrill.first()).toContainText("8 of 8");
    await page.getByRole("link", { name: "Assign drill", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Choose a drill" }),
    ).toBeVisible();
    await page.getByRole("button", { name: new RegExp(title) }).click();
    await page.getByRole("link", { name: "Assign drill", exact: true }).click();
    await expect(
      page.getByRole("checkbox", { name: /Sample Player/ }),
    ).toBeChecked();
    await expect(
      page.getByRole("checkbox", { name: /Sample Entrant/ }),
    ).not.toBeChecked();
    await page.getByLabel("Required sessions").fill("2");
    await page.getByLabel("Start date").fill("2026-11-01");
    await page.getByLabel("Due date (optional)").fill(due);
    await page.getByLabel("Target successes").fill("8");
    await page.getByRole("button", { name: "Publish assignment" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Assignment published." }),
    ).toBeVisible();
    const roster = page.getByRole("region", { name: "Assigned players" });
    await expect(
      roster.getByText("0 of 1 active players complete"),
    ).toBeVisible();

    const assignmentId = new URL(page.url()).pathname.split("/").at(-1);
    if (!assignmentId)
      throw new Error("The published assignment did not open.");
    const playerRoute = `/player/practice/assignments/${assignmentId}`;
    await player.bringToFront();
    await player.clock.setFixedTime(new Date("2026-11-20T18:00:00Z"));
    const practiceTab = player
      .getByRole("navigation", { name: "Player workspace" })
      .getByRole("link", { name: "Practice", exact: true });
    await practiceTab.click();
    const assigned = player
      .getByRole("region", { name: "My assignments" })
      .getByRole("link", { name: new RegExp(title) });
    await expect(assigned).toHaveAttribute("href", playerRoute);
    const homeTab = player
      .getByRole("navigation", { name: "Player workspace" })
      .getByRole("link", { name: "Home", exact: true });
    await homeTab.click();
    const openDrill = player.getByRole("link", {
      name: "Open drill",
      exact: true,
    });
    await expect(openDrill).toHaveAttribute("href", playerRoute);
    const planPanel = player.getByRole("region", { name: "Practice plan" });
    await expect(
      planPanel.getByRole("link", { name: new RegExp(title) }),
    ).toContainText("Due today");
    await player.screenshot({
      path: testInfo.outputPath("home-plan.png"),
      scale: "css",
    });
    await player.clock.setFixedTime(new Date("2026-11-22T18:00:00Z"));
    await openDrill.click();
    const personal = player.getByRole("region", { name: "Your progress" });
    await expect(
      personal.getByText("Not started", { exact: true }),
    ).toBeVisible();
    await enterSession(10, "9", due);
    await expect(saved).toBeVisible();
    await expect(
      player.getByText("1 of 2 on time", { exact: true }),
    ).toBeVisible();
    await player.goBack();
    await expect(personal.getByText("1 of 2 on-time sessions")).toBeVisible();
    await enterSession(10, "6", due);
    await expect(
      player.getByRole("alert").filter({
        hasText: "You already logged this drill version on that date.",
      }),
    ).toBeVisible();
    await player.getByRole("button", { name: "Save another session" }).click();
    await expect(saved).toBeVisible();
    await player.goBack();
    await enterSession(10, "4", "2026-11-21");
    await expect(saved).toBeVisible();
    await expect(player.getByText(/This session was late/)).toBeVisible();
    await player.goBack();

    await expect(personal.getByText("2 of 2 on-time sessions")).toBeVisible();
    await expect(personal.getByText("1 late session")).toBeVisible();
    await expect(
      personal.getByText("Target met in 1 of 3 sessions"),
    ).toBeVisible();
    await expect(personal.getByRole("link")).toHaveCount(3);
    await expect(
      personal.getByRole("link", { name: /Nov 21.*4 of 10.*Late/ }),
    ).toBeVisible();
    await expect(
      personal
        .getByText("Personal best", { exact: true })
        .locator("..")
        .getByText("9 of 10"),
    ).toBeVisible();
    await expect(
      personal
        .getByText("Latest", { exact: true })
        .locator("..")
        .getByText("4 of 10"),
    ).toBeVisible();
    expect(
      await player.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await player.screenshot({
      path: testInfo.outputPath("player-drill-progress.png"),
      fullPage: true,
    });
    if (phone) {
      await personal.evaluate((panel) =>
        panel.scrollIntoView({ block: "start" }),
      );
      await personal.screenshot({
        path: testInfo.outputPath("player-progress-panel.png"),
      });
    }

    await page.bringToFront();
    if (phone) await page.setViewportSize({ width: 320, height: 670 });
    await roster.getByRole("button", { name: "Refresh progress" }).click();
    await expect(
      roster.getByText("1 of 1 active players complete"),
    ).toBeVisible();
    const row = roster.getByRole("row", { name: /Sample Player/ });
    await expect(row.getByRole("cell")).toHaveText(["2/2Complete", "1", "1/3"]);
    const sessionDates = row.getByRole("button", {
      name: "Session dates for Sample Player",
    });
    await sessionDates.focus();
    await sessionDates.press("Enter");
    await expect(sessionDates).toBeFocused();
    await expect(sessionDates).toHaveAttribute("aria-expanded", "true");
    const focus = await sessionDates.evaluate((button) => {
      const playerName = button.closest("th")?.querySelector("strong");
      if (!playerName) throw new Error("The action must follow a player name.");
      const style = getComputedStyle(button);
      const bounds = button.getBoundingClientRect();
      const outlineReach =
        Number.parseFloat(style.outlineWidth) +
        Number.parseFloat(style.outlineOffset);
      return {
        outline: style.outlineStyle,
        clearance:
          bounds.top - outlineReach - playerName.getBoundingClientRect().bottom,
        width: bounds.width,
        height: bounds.height,
      };
    });
    expect(focus.outline).toBe("solid");
    expect(focus.clearance).toBeGreaterThanOrEqual(2);
    expect(focus.width).toBeGreaterThanOrEqual(44);
    expect(focus.height).toBeGreaterThanOrEqual(44);
    await expect(
      roster
        .getByRole("list", { name: "Session dates and scores" })
        .getByRole("listitem"),
    ).toHaveCount(3);
    await expect(
      roster.getByText("Late", { exact: true }).last(),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath("coach-drill-progress.png"),
      fullPage: true,
    });
    await page.clock.setFixedTime(new Date("2026-11-22T18:00:00Z"));
    await page.getByRole("link", { name: "Assignments", exact: true }).click();
    const week = page.getByRole("region", { name: "Weekly practice" });
    await week.getByRole("button", { name: /Weekly overview/ }).click();
    await expect(week.getByRole("progressbar")).toBeVisible();
    const playerWeek = week
      .locator("summary")
      .filter({ hasText: "Sample Player" });
    await playerWeek.click();
    const drillLink = week.getByRole("link", { name: new RegExp(title) });
    await expect(drillLink).toContainText("First 9 of 10 → Latest 4 of 10");
    await expect(drillLink).toContainText("2/2 on time · 1 late");
    await expect(week.getByText("Sample Entrant")).toHaveCount(0);
    await expect(playerWeek).toContainText(
      /Target met this week\s*(1\/3|2\/6)/,
    );
    await week.screenshot({
      path: testInfo.outputPath("coach-week.png"),
      scale: "css",
    });

    await player.bringToFront();
    await practiceTab.click();
    await expect(assigned).toHaveAccessibleName(
      /Season best 9 of 10.*2 of 2 on-time sessions complete/,
    );
    await expect(
      player.getByRole("progressbar", { name: "On-time plan progress" }),
    ).toBeVisible();
    await player.screenshot({
      path: testInfo.outputPath("player-week.png"),
      scale: "css",
      fullPage: true,
    });
    await player
      .getByRole("navigation", { name: "Practice views" })
      .getByRole("link", { name: "Sessions", exact: true })
      .click();
    const priorVersion = player
      .getByRole("region", { name: "My sessions" })
      .getByRole("link", { name: new RegExp(`${title}.*8 of 8`) });
    await expect(priorVersion).toHaveAttribute("href", earlierSession);
    await priorVersion.click();
    await player.getByText("Compare sessions", { exact: true }).click();
    await expect(personal.getByRole("link", { name: /8 of 8/ })).toBeVisible();
    await expect(personal.getByRole("link")).toHaveCount(1);

    // Release the finished page's emulator connections before the next sign-in.
    await player.close();
    const peer = await peerContext.newPage();
    await signIn(peer, playerRoute, "entrant@example.test", password);
    await expect(
      peer
        .getByRole("alert")
        .filter({ hasText: "The drill couldn’t be opened." }),
    ).toBeVisible();
    await expect(
      peer.getByRole("region", { name: "Your progress" }),
    ).toHaveCount(0);
    await peer.goto(new URL(page.url()).pathname);
    await expect(
      peer.getByRole("heading", { name: "Coach access required" }),
    ).toBeVisible();
    await peer.goto(coachPracticePath);
    await expect(
      peer.getByRole("heading", { name: "Coach access required" }),
    ).toBeVisible();
    await expect(
      peer.getByRole("region", { name: "Practice history" }),
    ).toHaveCount(0);
    await peer.close();

    await page.bringToFront();
    await page.goto(coachPracticePath);
    await expect(sessionsForDrill).toHaveCount(4);
    await expect(sessionsForDrill.first()).toContainText("Assigned");
    await expect(sessionsForDrill.first()).toContainText("4 of 10");
    await expect(
      sessionsForDrill.filter({ hasText: "Voluntary" }),
    ).toContainText("8 of 8");
    await page.screenshot({
      path: testInfo.outputPath("coach-player-practice.png"),
      fullPage: true,
    });
  } finally {
    await playerContext.close();
    await peerContext.close();
  }
});
