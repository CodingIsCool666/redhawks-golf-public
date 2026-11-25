import { randomUUID } from "node:crypto";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import {
  doc,
  getDocFromServer,
  setDoc,
  serverTimestamp,
} from "firebase/firestore";
import { invitationKey } from "../../src/domain/identity/invitations";
import { z } from "zod";
import { practiceIdSchema } from "../../src/domain/golf/values";

const codes = z.object({
  oobCodes: z
    .array(
      z.object({
        email: z.string(),
        oobCode: z.string(),
        requestType: z.string(),
      }),
    )
    .optional(),
});
const authUrl = "http://127.0.0.1:9099";

async function verifyDemoEmail(email: string) {
  let code = "";
  await expect
    .poll(async () => {
      const response = await fetch(
        authUrl + "/emulator/v1/projects/demo-redhawks-golf/oobCodes",
      );
      expect(response.ok).toBe(true);
      const emails = codes.parse(await response.json()).oobCodes ?? [];
      code =
        emails.find(
          (item) => item.email === email && item.requestType === "VERIFY_EMAIL",
        )?.oobCode ?? "";
      return Boolean(code);
    })
    .toBe(true);
  const response = await fetch(
    authUrl +
      "/identitytoolkit.googleapis.com/v1/accounts:update?key=emulator-only",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ oobCode: code }),
    },
  );
  expect(response.ok).toBe(true);
}

async function fillCredentials(page: Page, email: string, password: string) {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
}

async function countDeviceDrafts(page: Page) {
  return page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("redhawks-golf-local");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<number>((resolve, reject) => {
        const count = database
          .transaction("roundDrafts", "readonly")
          .objectStore("roundDrafts")
          .count();
        count.onsuccess = () => resolve(count.result);
        count.onerror = () => reject(count.error);
      });
    } finally {
      database.close();
    }
  });
}

async function playHoles(page: Page, first: number, scores: number[]) {
  for (const [index, strokes] of scores.entries()) {
    await expect(
      page.getByRole("heading", {
        name: "Hole " + (first + index),
        exact: true,
      }),
    ).toBeVisible();
    const score = page.getByRole("spinbutton", {
      name: "Strokes",
      exact: true,
    });
    await score.fill(String(strokes));
    await score.press("Enter");
  }
}

test("a preapproved coach goes straight from verified signup to the coach workspace", async ({
  page,
}) => {
  const email = "staff-" + randomUUID() + "@example.test";
  const env = await initializeTestEnvironment({
    projectId: "demo-redhawks-golf",
    firestore: { host: "127.0.0.1", port: 8080 },
  });
  const approval =
    "teams/demo-team/coachApprovals/" + (await invitationKey(email));
  try {
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), approval), {
        schemaVersion: 1,
        createdBy: "demo-coach",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await page.goto("/register");
    await fillCredentials(page, email, randomUUID());
    await page.getByRole("button", { name: "Create an account" }).click();
    await expect(
      page.getByRole("heading", { name: "Verify your email" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Send verification email" }).click();
    await verifyDemoEmail(email);
    await page.getByRole("button", { name: "I’ve verified my email" }).click();
    await expect(page).toHaveURL(/\/coach\/overview$/);
    await page.goto("/coach/members");
    await expect(
      page.getByRole("heading", { name: "Team access" }),
    ).toBeVisible();
    await env.withSecurityRulesDisabled(async (context) => {
      expect(
        (await getDocFromServer(doc(context.firestore(), approval))).exists(),
      ).toBe(false);
    });
  } finally {
    await env.cleanup();
  }
});

test("round setup fits an installed iPhone and clears the status bar", async ({
  page,
}, testInfo) => {
  const password = process.env.REDHAWKS_E2E_PASSWORD;
  if (!password)
    throw new Error("The emulator fixture password was not initialized.");
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "standalone", { value: true });
  });
  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto("/player/rounds/new");
  await fillCredentials(page, "player@example.test", password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Log a round" }),
  ).toBeVisible();
  await page.addStyleTag({ content: ":root { --safe-area-top: 62px; }" });

  const dateInput = page.getByLabel("Date played");
  await expect(dateInput).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  const courseSelect = page.getByRole("combobox", {
    name: "Course",
    exact: true,
  });
  const signOut = page.getByRole("button", { name: "Sign out" });
  const scoreModes = page
    .getByRole("group", { name: "Score format" })
    .locator("label");
  await expect(scoreModes).toHaveCount(2);

  for (const width of [206, 320, 402]) {
    await page.setViewportSize({ width, height: 874 });
    const [date, course, control] = await Promise.all([
      dateInput.boundingBox(),
      courseSelect.boundingBox(),
      signOut.boundingBox(),
    ]);
    if (!date || !course || !control)
      throw new Error("The round setup and header controls must be visible.");
    expect(date.x).toBeCloseTo(course.x, 0);
    expect(date.width).toBeCloseTo(course.width, 0);
    // Simulated 62px system inset plus a compact 12px Home Screen guard.
    expect(control.y).toBeGreaterThanOrEqual(74);
    if (width === 402) {
      expect(control.y).toBeLessThan(90);
      await page
        .getByRole("link", { name: "Redhawks Golf" })
        .click({ trial: true });
    }
    expect(control.height).toBeGreaterThanOrEqual(44);
    expect(control.x + control.width).toBeLessThanOrEqual(width);
    expect(
      await scoreModes.evaluateAll((labels) =>
        labels.every((label) => label.scrollWidth <= label.clientWidth),
      ),
    ).toBe(true);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await signOut.click({ trial: true });
  }
  await page.screenshot({ path: testInfo.outputPath("phone-round-setup.png") });
  await courseSelect.selectOption("$other");
  await page.getByLabel("Course name").fill("Single Start Nine");
  await page.getByRole("radio", { name: "Front nine" }).check();
  await page.locator("form.entry-form").evaluate((form) => {
    if (!(form instanceof HTMLFormElement))
      throw new Error("Round form missing.");
    form.requestSubmit();
    form.requestSubmit();
  });
  await expect(
    page.getByRole("spinbutton", { name: "Total strokes" }),
  ).toBeVisible();
  expect(await countDeviceDrafts(page)).toBe(1);
});

test("coach approval permits practice logging and revocation closes access", async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const installed = testInfo.project.name === "webkit";
  test.setTimeout(installed ? 180_000 : 120_000);
  page.setDefaultTimeout(12_000);
  const password = process.env.REDHAWKS_E2E_PASSWORD;
  if (!password)
    throw new Error("The emulator fixture password was not initialized.");
  const applicant = randomUUID();
  const email = "applicant-" + applicant + "@example.test";
  const name = `Sample applicant ${testInfo.project.name} ${applicant.slice(0, 8)}`;
  if (installed)
    await page.context().addInitScript(() => {
      Object.defineProperty(navigator, "standalone", { value: true });
    });

  await page.goto("/coach/members");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  const installHelp = page.getByText("Install Redhawks Golf", { exact: true });
  if (installed) {
    await expect(installHelp).toHaveCount(0);
  } else {
    await installHelp.click();
    await expect(
      page.getByText("Open as Web App", { exact: true }),
    ).toBeVisible();
  }
  await page.getByRole("link", { name: "Create an account" }).click();
  await expect(
    page.getByRole("heading", { name: "Create an account" }),
  ).toBeVisible();
  await fillCredentials(page, email, password);
  await page.getByRole("button", { name: "Create an account" }).click();
  await expect(
    page.getByRole("heading", { name: "Verify your email" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Send verification email" }).click();
  await expect(
    page.getByText("Verification email sent.", { exact: false }),
  ).toBeVisible();
  await verifyDemoEmail(email);
  await page.getByRole("button", { name: "I’ve verified my email" }).click();
  await expect(
    page.getByRole("heading", { name: "Request team access" }),
  ).toBeVisible();
  await expect(page.getByText(/No invitation for this address/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Request access" }),
  ).toHaveCount(0);
  const coachContext = await browser.newContext({
    baseURL,
    viewport: { width: 1440, height: 900 },
  });
  try {
    const coach = await coachContext.newPage();
    coach.setDefaultTimeout(15_000);
    await coach.goto("/coach/members");
    await fillCredentials(coach, "coach@example.test", password);
    await coach.getByRole("button", { name: "Sign in" }).click();
    await expect(
      coach.getByRole("heading", { name: "Team access" }),
    ).toBeVisible();
    await coach.setViewportSize({ width: 320, height: 730 });
    const spare = "Sample reserve " + applicant.slice(0, 8);
    await coach.getByRole("button", { name: "Invite players" }).click();
    await coach.getByRole("button", { name: "Paste roster" }).click();
    await coach.getByLabel("Names and emails").fill(spare + "\t" + email);
    await coach.getByRole("button", { name: "Save invitations" }).click();
    await expect(page.getByText(spare, { exact: true })).toBeVisible();
    await coach
      .getByRole("button", { name: "Withdraw invitation for " + spare })
      .click();
    await coach.getByRole("button", { name: "Confirm withdrawal" }).click();
    await expect(
      page.getByText(/No invitation for this address/),
    ).toBeVisible();
    await coach.getByRole("button", { name: "Invite players" }).click();
    await coach.getByLabel("Player name").fill(name);
    await coach.getByLabel("Player email").fill(email.toUpperCase());
    expect(
      await coach.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await coach
      .getByRole("button", { name: "Save invitation", exact: true })
      .click();
    await expect(
      coach.getByRole("button", { name: "Withdraw invitation for " + name }),
    ).toBeVisible();
    await expect(page.getByText(name, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Request access" }).click();
    await expect(
      page.getByRole("heading", { name: "Request pending" }),
    ).toBeVisible();
    await page.goto("/player/home");
    await expect(
      page.getByRole("heading", { name: "Request pending" }),
    ).toBeVisible();

    await coach.setViewportSize({ width: 1440, height: 900 });
    await coach.getByRole("link", { name: "Settings", exact: true }).click();
    await expect(coach).toHaveURL(/\/coach\/settings$/);
    await expect(
      coach.getByText("Connect to the team to open the coaching workspace", {
        exact: false,
      }),
    ).toBeVisible();
    await coach.setViewportSize({ width: 206, height: 720 });
    expect(
      await coach.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await coach.setViewportSize({ width: 1440, height: 900 });
    await coach.getByRole("link", { name: "Team access", exact: true }).click();
    await coach.getByRole("button", { name: "Approve " + name }).click();
    await expect(page.getByRole("heading", { name: "My team" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Log a round" })).toBeVisible({
      timeout: 12_000,
    });
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await expect(page).toHaveURL(/\/player\/settings$/);
    await expect(
      page.getByRole("region", { name: "Offline access" }).getByRole("status"),
    ).toHaveText("App files ready for offline use.");
    if (installed) {
      await expect(
        page.getByText("You opened Redhawks Golf as an app."),
      ).toBeVisible();
    } else {
      await expect(
        page.getByText("iPhone or iPad", { exact: true }),
      ).toBeHidden();
      await installHelp.click();
      await expect(
        page.getByText("iPhone or iPad", { exact: true }),
      ).toBeVisible();
    }
    await page
      .getByRole("navigation", { name: "Player workspace" })
      .getByRole("link", { name: "Stats" })
      .click();
    await page
      .getByRole("combobox", { name: "Round type" })
      .selectOption("practice");
    await expect(
      page.getByText("No 18-hole rounds in this view."),
    ).toBeVisible();

    const logStarted = Date.now();
    await page.getByRole("link", { name: "Log a round" }).click();
    await expect(
      page.getByRole("radio", { name: "Total score" }),
    ).toBeChecked();
    await page
      .getByRole("combobox", { name: "Course", exact: true })
      .selectOption("$other");
    await page.getByLabel("Course name").fill("Pecan Run");
    await page.getByRole("radio", { name: "Full 18" }).check();
    await page.getByRole("button", { name: "Continue to score" }).click();
    await page.getByRole("spinbutton", { name: "Total strokes" }).fill("76");
    await page.getByRole("button", { name: "Review round" }).click();
    await expect(
      page.getByRole("heading", { name: "Review round" }),
    ).toBeVisible();
    await testInfo.attach("total-entry-timing", {
      body: JSON.stringify({ millisecondsToReview: Date.now() - logStarted }),
      contentType: "application/json",
    });
    await page.getByRole("button", { name: "Edit score", exact: true }).click();
    const total = page.getByRole("spinbutton", { name: "Total strokes" });
    await total.fill("501");
    await expect(page.getByRole("status")).toContainText(
      "Fix the invalid number to save these changes.",
    );
    await total.fill("77");
    await expect(page.getByText("Draft saved on this device")).toBeVisible();
    await expect(total).toBeFocused();
    const shortGameToggle = page.locator("summary").filter({
      hasText: /^Short-game stats/,
    });
    const proximity = page.getByRole("spinbutton", {
      name: /^100-yard proximity/,
    });
    const recovery = page.getByRole("combobox", { name: /^Up-and-down/ });
    const inside160 = page.getByRole("spinbutton", {
      name: /^Strokes from 160/,
    });
    const hole = page.getByRole("combobox", { name: "Hole", exact: true });
    await expect(proximity).toBeHidden();
    await shortGameToggle.focus();
    await shortGameToggle.press("Enter");
    await expect(shortGameToggle).toBeFocused();
    await expect(proximity).toHaveAccessibleName("100-yard proximity (ft)");
    await expect(proximity).toHaveAccessibleDescription(
      /first approach from 100 yards or closer/,
    );
    await recovery.selectOption("missed");
    await proximity.fill("-1");
    await hole.selectOption("2");
    await expect(hole).toHaveValue("1");
    await proximity.fill("0");
    await inside160.fill("3");
    await expect(page.getByText("Draft saved on this device")).toBeVisible();
    await hole.selectOption("2");
    await expect(proximity).toHaveValue("");
    await recovery.selectOption("made");
    await proximity.fill("12");
    await inside160.fill("4");
    await hole.selectOption("1");
    await expect(recovery).toHaveValue("missed");
    await expect(proximity).toHaveValue("0");
    await expect(page.getByText("Draft saved on this device")).toBeVisible();
    const originalViewport = page.viewportSize();
    for (const viewport of [
      { width: 206, height: 780 },
      { width: 320, height: 780 },
      { width: 402, height: 874 },
      { width: 1440, height: 900 },
    ]) {
      const { width } = viewport;
      await page.setViewportSize(viewport);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      for (const field of [hole, recovery, proximity, inside160]) {
        const box = await field.boundingBox();
        expect(box).not.toBeNull();
        expect(box?.height).toBeGreaterThanOrEqual(44);
        expect(box?.x).toBeGreaterThanOrEqual(0);
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
      }
      if (width > 206) {
        await shortGameToggle.scrollIntoViewIfNeeded();
        await page.screenshot({
          path: testInfo.outputPath(`short-game-entry-${width}.png`),
        });
      }
    }
    if (originalViewport) await page.setViewportSize(originalViewport);
    await page.reload();
    await expect(total).toHaveValue("77", { timeout: 12_000 });
    await shortGameToggle.click();
    await expect(proximity).toHaveValue("0");
    await hole.selectOption("2");
    await expect(proximity).toHaveValue("12");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath("practice-total.png"),
      fullPage: true,
    });

    await page.getByRole("button", { name: "Review round" }).click();
    await page.waitForFunction(
      () => navigator.serviceWorker.controller !== null,
    );
    await page.context().setOffline(true);
    try {
      await page
        .getByRole("button", { name: "Save round", exact: true })
        .click();
      await expect(
        page.getByText("Saved on this device. Waiting to sync."),
      ).toBeVisible();
      await expect(page.getByLabel("Recorded short-game stats")).toContainText(
        "6.0 ft · 2 recorded shots",
      );
      await expect(
        page.getByText("Saved to the team", { exact: true }),
      ).toHaveCount(0);
      if (installed) {
        await page.evaluate(() => sessionStorage.clear());
        await page.clock.setFixedTime(Date.now() + 65 * 60_000);
        await page.goto("/", { waitUntil: "domcontentloaded" });
        await page.getByRole("link", { name: /Pecan Run/ }).click();
      } else {
        await page.reload({ waitUntil: "domcontentloaded" });
      }
      await expect(
        page.getByText("Saved on this device. Waiting to sync."),
      ).toBeVisible();
      await expect(
        page.getByText("Saved to the team", { exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Retry sync" }),
      ).toHaveCount(0);
      await page.screenshot({
        path: testInfo.outputPath("offline-draft-reopened.png"),
        fullPage: true,
      });
      if (installed) {
        await page
          .getByRole("main")
          .getByRole("link", { name: "Rounds", exact: true })
          .click();
        await page.getByRole("link", { name: "Settings", exact: true }).click();
        await expect(page).toHaveURL(/\/player\/settings$/);
        expect(await countDeviceDrafts(page)).toBe(1);
      }
    } finally {
      if (installed) await page.clock.setFixedTime(Date.now());
      await page.context().setOffline(false);
    }
    if (installed) {
      await expect
        .poll(() => countDeviceDrafts(page), { timeout: 15_000 })
        .toBe(0);
      await page
        .getByRole("navigation", { name: "Player workspace" })
        .getByRole("link", { name: "Rounds", exact: true })
        .click();
      await page.getByRole("link", { name: /Pecan Run/ }).click();
    }
    await expect(
      page.getByText("Saved to the team", { exact: true }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByLabel("Recorded short-game stats")).toContainText(
      "50.0% · 1 of 2 chances",
    );
    const savedRoundUrl = page.url();
    await page.getByRole("button", { name: "Edit score", exact: true }).click();
    await expect(total).toHaveValue("77");
    const otherDevice = await browser.newContext({ baseURL });
    await page.context().setOffline(true);
    try {
      await total.fill("79");
      await page.getByRole("button", { name: "Review round" }).click();
      await page
        .getByRole("button", { name: "Save round", exact: true })
        .click();
      await expect(
        page.getByText("Saved on this device. Waiting to sync."),
      ).toBeVisible();

      const other = await otherDevice.newPage();
      await other.goto(savedRoundUrl);
      await fillCredentials(other, email, password);
      await other.getByRole("button", { name: "Sign in" }).click();
      await other
        .getByRole("button", { name: "Edit score", exact: true })
        .click();
      await other.getByRole("spinbutton", { name: "Total strokes" }).fill("74");
      await other.getByText("Add round stats", { exact: false }).click();
      const gir = other.getByRole("group", { name: "Greens in regulation" });
      await gir.getByRole("spinbutton", { name: "Hit", exact: true }).fill("8");
      await other.getByRole("button", { name: "Review round" }).click();
      await expect(other.getByRole("alert")).toContainText(
        "enter both numbers",
      );
      await gir.getByRole("spinbutton", { name: "Recorded holes" }).fill("12");
      await other.getByRole("button", { name: "Review round" }).click();
      await other
        .getByRole("button", { name: "Save round", exact: true })
        .click();
      await expect(
        other.getByText("Saved to the team", { exact: true }),
      ).toBeVisible({ timeout: 15_000 });
    } finally {
      await otherDevice.close();
      await page.context().setOffline(false);
    }
    const comparison = page.getByRole("group", { name: "Compare scorecards" });
    const localCard = comparison.getByRole("region", {
      name: "This device’s scorecard",
    });
    const teamCard = comparison.getByRole("region", {
      name: "Team’s saved scorecard",
    });
    await expect(localCard.getByText("79", { exact: true })).toBeVisible({
      timeout: 15_000,
    });
    await expect(teamCard.getByText("74", { exact: true })).toBeVisible({
      timeout: 15_000,
    });
    await expect(comparison.getByText("77", { exact: true })).toHaveCount(0);
    const [localPosition, teamPosition] = await Promise.all([
      localCard.boundingBox(),
      teamCard.boundingBox(),
    ]);
    if (!localPosition || !teamPosition)
      throw new Error("Both scorecards must be available for comparison.");
    if (installed) {
      expect(teamPosition.y).toBeGreaterThanOrEqual(
        localPosition.y + localPosition.height,
      );
    } else {
      expect(teamPosition.x).toBeGreaterThanOrEqual(
        localPosition.x + localPosition.width,
      );
    }
    await page.screenshot({
      path: testInfo.outputPath("practice-conflict.png"),
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Discard draft", exact: true })
      .click();
    await page
      .getByRole("region", { name: "Discard this draft?" })
      .getByRole("button", { name: "Discard draft", exact: true })
      .click();
    await expect(
      page.getByText("Saved to the team", { exact: true }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("8 of 12", { exact: true })).toBeVisible({
      timeout: 15_000,
    });
    await page.screenshot({
      path: testInfo.outputPath("practice-saved.png"),
      fullPage: true,
    });
    await page
      .getByRole("main")
      .getByRole("link", { name: "Rounds", exact: true })
      .click();
    await expect(page.getByRole("link", { name: /Pecan Run/ })).toHaveCount(1);

    await page.getByRole("link", { name: "Log a round" }).click();
    const date = page.getByLabel("Date played");
    const course = page.getByRole("combobox", { name: "Course", exact: true });
    const courseName = page.getByLabel("Course name");
    const backNine = page.getByRole("radio", { name: "Back nine" });
    const detailed = page.getByRole("radio", { name: "Hole by hole" });
    const pars = page.getByLabel("Pars in hole order");
    await course.selectOption("$other");
    await courseName.fill("Juniper Nine");
    await backNine.check();
    await detailed.check();
    await pars.fill("4 5 3 4 4 5 3 4 4");
    // Establish the selected date before intentionally disconnecting the form.
    await expect(async () => {
      await date.fill("2026-08-16", { timeout: 3000 });
      await expect(date).toHaveValue("2026-08-16", { timeout: 1000 });
    }).toPass({ timeout: 12_000 });

    await page.context().setOffline(true);
    try {
      await expect(
        page.getByText("Reconnect to continue setting up this round."),
      ).toBeVisible();
      await expect(courseName).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Continue to score" }),
      ).toHaveCount(0);
    } finally {
      await page.context().setOffline(false);
    }
    await expect(date).toHaveValue("2026-08-16");
    await expect(course).toHaveValue("$other");
    await expect(courseName).toHaveValue("Juniper Nine");
    await expect(backNine).toBeChecked();
    await expect(detailed).toBeChecked();
    await expect(pars).toHaveValue("4 5 3 4 4 5 3 4 4");

    await page.getByRole("button", { name: "Continue to score" }).click();
    await expect(page.getByRole("heading", { name: "Hole 10" })).toBeVisible();
    await page
      .getByRole("spinbutton", { name: "Strokes", exact: true })
      .fill("4");
    const putts = page.getByRole("spinbutton", { name: "Putts", exact: true });
    await putts.fill("0");
    await expect(page.getByText("Draft saved on this device")).toBeVisible();
    await expect(putts).toBeFocused();
    await shortGameToggle.click();
    const detailedProximity = page.getByRole("spinbutton", {
      name: /^100-yard proximity/,
    });
    await detailedProximity.fill("7");
    await expect(page.getByText("Draft saved on this device")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Hole 11" })).toBeVisible();
    await page.getByRole("button", { name: "Previous" }).click();
    await expect(putts).toHaveValue("0");
    await shortGameToggle.click();
    await expect(detailedProximity).toHaveValue("7");
    await page.getByRole("button", { name: "Next hole" }).click();
    await playHoles(page, 11, [5, 3, 4, 4, 5, 3, 4, 4]);
    await expect(
      page.getByRole("table", { name: "Hole scores" }).getByRole("row"),
    ).toHaveCount(10);
    await expect(page.getByLabel("Recorded short-game stats")).toContainText(
      "7.0 ft",
    );
    await page.getByRole("button", { name: "Save round", exact: true }).click();
    await expect(
      page.getByText("Saved to the team", { exact: true }),
    ).toBeVisible({ timeout: 15_000 });
    await page
      .getByRole("main")
      .getByRole("link", { name: "Rounds", exact: true })
      .click();
    await page
      .getByRole("navigation", { name: "Player workspace" })
      .getByRole("link", { name: "Stats" })
      .click();
    await page
      .getByRole("combobox", { name: "Round type" })
      .selectOption("practice");
    await expect(page.getByText("66.7%", { exact: true })).toBeVisible();
    await expect(page.getByText("74.0", { exact: true })).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath("player-stats.png"),
    });
    await page.getByRole("button", { name: "9 holes", exact: true }).click();
    await expect(page.getByText("36.0", { exact: true })).toBeVisible();

    await coach.getByRole("link", { name: "Performance", exact: true }).click();
    await coach
      .getByRole("combobox", { name: "Round type" })
      .selectOption("practice");
    const playerRow = coach
      .getByRole("row")
      .filter({ has: coach.getByRole("button", { name, exact: true }) });
    await expect(
      playerRow.getByRole("cell", { name: "74.0", exact: true }),
    ).toBeVisible({ timeout: 12_000 });
    await coach.screenshot({
      path: testInfo.outputPath("coach-performance.png"),
      fullPage: true,
    });
    await playerRow.getByRole("button", { name, exact: true }).click();
    await expect(coach.getByText("66.7%", { exact: true })).toBeVisible();

    await page
      .getByRole("navigation", { name: "Player workspace" })
      .getByRole("link", { name: "Rounds" })
      .click();
    await page.getByRole("link", { name: /Juniper Nine/ }).click();
    await page
      .getByRole("button", { name: "Delete round", exact: true })
      .click();
    await page.getByRole("button", { name: "Confirm deletion" }).click();
    await expect(
      page.getByRole("heading", { name: "Rounds", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /Juniper Nine/ })).toHaveCount(
      0,
    );

    await page.getByRole("link", { name: "Log a round" }).click();
    await page
      .getByRole("combobox", { name: "Course", exact: true })
      .selectOption("$other");
    await page.getByLabel("Course name").fill("Elm Creek");
    await page.getByRole("radio", { name: "Full 18" }).check();
    await page.getByRole("radio", { name: "Hole by hole" }).check();
    const ninePars = [4, 5, 3, 4, 4, 5, 3, 4, 4];
    const fullPars = [...ninePars, ...ninePars];
    await page.getByLabel("Pars in hole order").fill(fullPars.join(" "));
    await page.getByRole("button", { name: "Continue to score" }).click();
    await playHoles(page, 1, fullPars);
    await expect(
      page.getByRole("table", { name: "Hole scores" }).getByRole("row"),
    ).toHaveCount(19);
    await page.getByRole("button", { name: "Save round", exact: true }).click();
    await expect(
      page.getByText("Saved to the team", { exact: true }),
    ).toBeVisible({ timeout: 15_000 });

    await page
      .getByRole("main")
      .getByRole("link", { name: "Rounds", exact: true })
      .click();
    await page.getByRole("link", { name: "Log a round" }).click();
    await page
      .getByRole("combobox", { name: "Course", exact: true })
      .selectOption("$other");
    await page.getByLabel("Course name").fill("Cypress Ridge");
    await page.getByRole("radio", { name: "Front nine" }).check();
    await page.getByRole("radio", { name: "Total score" }).check();
    await page.getByRole("button", { name: "Continue to score" }).click();
    await page.getByRole("spinbutton", { name: "Total strokes" }).fill("44");
    await expect(page.getByText("Draft saved on this device")).toBeVisible();
    const unsubmittedRoundId = practiceIdSchema.parse(
      new URL(page.url()).pathname.split("/").at(-1),
    );
    const signOut = page.getByRole("button", { name: "Sign out", exact: true });
    await signOut.click();
    const signOutReview = page.getByRole("dialog", {
      name: "Review drafts before signing out",
    });
    await expect(
      signOutReview.getByRole("link", { name: "Open Rounds" }),
    ).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("draft-sign-out-review.png"),
    });
    await signOutReview.getByRole("button", { name: "Stay signed in" }).click();
    await expect(signOut).toBeFocused();
    await expect(
      page.getByRole("spinbutton", { name: "Total strokes" }),
    ).toHaveValue("44");

    await page
      .getByRole("main")
      .getByRole("link", { name: "Rounds", exact: true })
      .click();
    await page.getByRole("button", { name: /Filter rounds/ }).click();
    const historyType = page.getByRole("combobox", { name: "Round type" });
    await historyType.selectOption("tournament");
    await expect(historyType).toHaveValue("tournament");
    await expect(
      page.getByRole("region", { name: "Saved rounds" }),
    ).toHaveCount(0);
    await page
      .getByRole("region", { name: "In progress" })
      .getByRole("link", { name: /Cypress Ridge/ })
      .click();
    await expect(
      page.getByRole("spinbutton", { name: "Total strokes" }),
    ).toHaveValue("44");

    await page.goto("/coach/members");
    await expect(
      page.getByRole("heading", { name: "Coach access required" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Return to team home" }).click();
    const waitingDraft = page.getByText(
      "Saved on this device. Waiting to sync.",
    );
    if (installed) {
      await page.getByRole("link", { name: /Cypress Ridge/ }).click();
      await page.getByRole("button", { name: "Review round" }).click();
      await page.context().setOffline(true);
      await page
        .getByRole("button", { name: "Save round", exact: true })
        .click();
      await expect(waitingDraft).toBeVisible();
    }
    await coach.getByRole("link", { name: "Team access", exact: true }).click();
    await coach
      .getByRole("button", { name: "Revoke access for " + name })
      .click();
    await coach.getByRole("button", { name: "Confirm revocation" }).click();
    const rosterRow = coach
      .getByRole("listitem")
      .filter({ hasText: name })
      .filter({ hasText: "Access revoked" });
    await expect(
      rosterRow.getByText("Access revoked", { exact: true }),
    ).toBeVisible({ timeout: 15_000 });
    await page.bringToFront();
    if (installed) {
      await expect(waitingDraft).toBeVisible();
      expect(await countDeviceDrafts(page)).toBe(1);
      await page.context().setOffline(false);
    }
    await expect(
      page.getByRole("heading", { name: "Access revoked" }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByText("Round drafts on this device were removed."),
    ).toBeVisible();
    expect(await countDeviceDrafts(page)).toBe(0);
    await expect(page.getByRole("link", { name: "Log a round" })).toHaveCount(
      0,
    );
    const emulator = await initializeTestEnvironment({
      projectId: "demo-redhawks-golf",
      firestore: { host: "127.0.0.1", port: 8080 },
    });
    try {
      await emulator.withSecurityRulesDisabled(async (fixture) => {
        const unsubmitted = await getDocFromServer(
          doc(
            fixture.firestore(),
            "teams",
            "demo-team",
            "rounds",
            unsubmittedRoundId,
          ),
        );
        expect(unsubmitted.exists()).toBe(false);
      });
    } finally {
      await emulator.cleanup();
    }

    // Reopen the page to check a fresh server read as well as the acknowledged change.
    await coach.reload();
    await expect(
      rosterRow.getByText("Access revoked", { exact: true }),
    ).toBeVisible({ timeout: 15_000 });
    await coach.getByRole("button", { name: "Sign out" }).click();
    await expect(coach.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(coach.getByRole("heading", { name: "Roster" })).toHaveCount(0);
  } finally {
    await coachContext.close();
  }
});
