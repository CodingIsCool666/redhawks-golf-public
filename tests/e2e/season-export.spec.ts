import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { practiceId } from "../fixtures/golf";

async function openSettings(page: Page, role: "player" | "coach") {
  const password = process.env.REDHAWKS_E2E_PASSWORD;
  if (!password)
    throw new Error("The emulator fixture password was not initialized.");
  await page.goto(`/${role}/settings`);
  await page.getByLabel("Email", { exact: true }).fill(`${role}@example.test`);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const panel = page.getByRole("region", { name: "Export data" });
  await expect(panel.getByLabel("Season", { exact: true })).toHaveValue(
    "fall-2026",
  );
  return panel;
}

test("prepares and downloads only the player's own rounds", async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(90_000);
  const panel = await openSettings(page, "player");
  const form = panel.getByRole("group", { name: "Export options" });
  for (const viewport of [
    { width: 206, height: 700 },
    { width: 320, height: 780 },
    { width: 402, height: 874 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    const layout = await form.evaluate((element) => ({
      right: element.getBoundingClientRect().right,
      maxRight: document.documentElement.clientWidth,
      overflow:
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
      minimumTarget: Math.min(
        ...[...element.querySelectorAll("select")].map(
          (input) => input.getBoundingClientRect().height,
        ),
      ),
    }));
    expect(layout.right).toBeLessThanOrEqual(layout.maxRight);
    expect(layout.overflow).toBe(0);
    expect(layout.minimumTarget).toBeGreaterThanOrEqual(44);
    await page.screenshot({
      path: testInfo.outputPath(`player-export-${viewport.width}.png`),
      fullPage: true,
    });
  }
  await panel.getByLabel("Season", { exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(panel.getByLabel("File format")).toBeFocused();
  await panel.getByLabel("Round type").selectOption("practice");
  await panel.getByLabel("Holes played").selectOption("18");
  await panel.getByRole("button", { name: "Prepare download" }).click();
  const link = panel.getByRole("link", { name: "Download CSV" });
  await expect(link).toBeVisible({ timeout: 30_000 });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    link.click(),
  ]);
  const file = await download.path();
  const csv = await readFile(file, "utf8");
  expect(download.suggestedFilename()).toBe("redhawks-fall-2026-my-rounds.csv");
  expect(csv).toContain(practiceId(100));
  expect(csv).not.toContain(practiceId(111));
  expect(csv).not.toContain("Player ID");
  await context.setOffline(true);
  await expect(
    panel.getByText("Reconnect to the team to prepare a download."),
  ).toBeVisible();
  await expect(link).toHaveCount(0);
});

test("offers a versioned team package without profile or account records", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  const panel = await openSettings(page, "coach");
  await panel.getByLabel("File format").selectOption("json");
  await expect(panel.getByLabel("Round type")).toHaveCount(0);
  await expect(
    panel.getByText("Store team exports in a school-approved location."),
  ).toBeVisible();
  await panel.getByRole("button", { name: "Prepare download" }).click();
  const link = panel.getByRole("link", { name: "Download JSON" });
  await expect(link).toBeVisible({ timeout: 45_000 });
  await page.screenshot({
    path: testInfo.outputPath("coach-export-ready.png"),
    fullPage: true,
  });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    link.click(),
  ]);
  expect(download.suggestedFilename()).toBe(
    "redhawks-fall-2026-team-season.json",
  );
  const content: unknown = JSON.parse(
    await readFile(await download.path(), "utf8"),
  );
  expect(content).toMatchObject({
    exportVersion: 1,
    audience: "coach",
    teamId: "demo-team",
    seasonId: "fall-2026",
    checksum: expect.stringMatching(/^[a-f0-9]{64}$/),
    collections: {
      rounds: expect.arrayContaining([
        expect.objectContaining({ id: practiceId(100) }),
        expect.objectContaining({ id: practiceId(111) }),
      ]),
    },
  });
  expect(content).not.toHaveProperty("collections.users");
  expect(content).not.toHaveProperty("collections.members");
});
