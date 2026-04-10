import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { practiceId } from "../fixtures/golf";

async function signIn(
  page: Page,
  path: string,
  email: string,
  password: string,
) {
  await page.goto(path);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

async function saveDraft(page: Page, course: string, strokes: string) {
  await page.goto("/player/rounds/new");
  await page.getByLabel("Date played").fill("2026-11-29");
  await page
    .getByRole("combobox", { name: "Course", exact: true })
    .selectOption("$other");
  await page.getByLabel("Course name").fill(course);
  await page
    .getByRole("combobox", { name: "Holes played" })
    .selectOption("front9");
  await page.getByRole("button", { name: "Continue to score" }).click();
  await page.getByRole("spinbutton", { name: "Total strokes" }).fill(strokes);
  await expect(page.getByText("Draft saved on this device")).toBeVisible();
  return new URL(page.url()).pathname;
}

test("E15 keeps both accounts’ scorecards private across an offline relaunch", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  const password = process.env.REDHAWKS_E2E_PASSWORD;
  if (!password)
    throw new Error("The emulator fixture password was not initialized.");
  const firstRound = `/player/rounds/${practiceId(100)}`;
  const secondRound = `/player/rounds/${practiceId(111)}`;
  const firstCourse = "First Account Nine";
  const secondCourse = "Second Account Nine";

  await context.addInitScript(() => {
    Object.defineProperty(navigator, "standalone", { value: true });
    const openCursor = IDBIndex.prototype.openCursor;
    IDBIndex.prototype.openCursor = function (this: IDBIndex, ...input) {
      if (
        this.objectStore.name === "roundDrafts" &&
        document.documentElement?.dataset.testDraftReadError === "true"
      )
        throw new DOMException("Test draft read failed", "UnknownError");
      return openCursor.apply(this, input);
    };
  });

  await signIn(page, firstRound, "player@example.test", password);
  await expect(page.getByText("90", { exact: true })).toBeVisible();
  const firstDraft = await saveDraft(page, firstCourse, "43");

  await page.evaluate(() => {
    document.documentElement.dataset.testDraftReadError = "true";
  });
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  const review = page.getByRole("dialog", {
    name: "Review drafts before signing out",
  });
  const keepDrafts = review.getByRole("button", {
    name: "Sign out and keep drafts",
  });
  await expect(keepDrafts).toBeVisible();
  await page.evaluate(() => {
    delete document.documentElement.dataset.testDraftReadError;
  });
  await keepDrafts.click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  await signIn(page, secondRound, "entrant@example.test", password);
  await expect(page.getByText("85", { exact: true })).toBeVisible();
  for (const path of [firstRound, firstDraft]) {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { name: "Round unavailable" }),
    ).toBeVisible();
  }
  const secondDraft = await saveDraft(page, secondCourse, "47");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  const reopened = await context.newPage();
  try {
    await page.close();
    await reopened.goto("/", { waitUntil: "domcontentloaded" });
    await reopened
      .getByRole("link", { name: new RegExp(secondCourse) })
      .click();
    await expect(
      reopened.getByRole("spinbutton", { name: "Total strokes" }),
    ).toHaveValue("47");
    await reopened.goto(firstDraft, { waitUntil: "domcontentloaded" });
    await expect(
      reopened.getByRole("heading", { name: "Round unavailable" }),
    ).toBeVisible();
    await expect(
      reopened.getByRole("heading", { name: firstCourse }),
    ).toHaveCount(0);
  } finally {
    await context.setOffline(false);
  }

  await reopened.getByRole("button", { name: "Sign out", exact: true }).click();
  const discardDrafts = reopened.getByRole("button", {
    name: "Discard drafts and sign out",
  });
  await discardDrafts.click();
  await expect(
    reopened.getByRole("heading", { name: "Sign in" }),
  ).toBeVisible();
  await signIn(reopened, firstDraft, "player@example.test", password);
  await expect(
    reopened.getByRole("spinbutton", { name: "Total strokes" }),
  ).toHaveValue("43");
  await reopened.goto(secondDraft);
  await expect(
    reopened.getByRole("heading", { name: "Round unavailable" }),
  ).toBeVisible();
});
