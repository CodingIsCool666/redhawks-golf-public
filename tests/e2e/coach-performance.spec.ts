import { expect, test } from "@playwright/test";

test("coach compares player-weighted averages and opens filtered profiles", async ({
  page,
}, testInfo) => {
  const password = process.env.REDHAWKS_E2E_PASSWORD;
  if (!password)
    throw new Error("The emulator fixture password was not initialized.");
  await page.goto("/coach/overview");
  await page.getByLabel("Email", { exact: true }).fill("coach@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();

  const kind = page.getByRole("combobox", { name: "Round type" });
  const period = page.getByRole("combobox", { name: "Period" });
  await expect(kind).toHaveValue("tournament");
  // The other regression logs new rounds on the emulator's current date.
  await page.clock.setFixedTime(new Date("2026-11-29T18:00:00Z"));
  await period.selectOption("90");
  await kind.selectOption("practice");

  const averages = page.getByRole("region", { name: "Team averages" });
  await expect(averages.getByText("84.6", { exact: true })).toBeVisible();
  await expect(averages.getByText("75.0%", { exact: true })).toBeVisible();
  await expect(averages.getByText("63.9%", { exact: true })).toBeVisible();
  await expect(averages.getByText(/2 of \d+ players/)).toHaveCount(3);

  const workspace = page.getByRole("region", { name: "Player comparison" });
  const table = workspace.getByRole("table");
  const playerRow = table.getByRole("row").filter({
    has: page.getByRole("rowheader", { name: "Sample Player", exact: true }),
  });
  const entrantRow = table.getByRole("row").filter({
    has: page.getByRole("rowheader", { name: "Sample Entrant", exact: true }),
  });
  const player = playerRow.getByRole("button", { name: "Sample Player" });
  await expect(table.getByRole("row").nth(1)).toContainText("Sample Player");
  await expect(
    playerRow.getByRole("cell", { name: "10", exact: true }),
  ).toBeVisible();
  await expect(
    entrantRow.getByRole("cell", { name: "87.5", exact: true }),
  ).toBeVisible();
  await expect(
    entrantRow.getByRole("cell", { name: "2", exact: true }),
  ).toBeVisible();

  const comparison = workspace.getByRole("combobox", { name: "Compare by" });
  await comparison.selectOption("gir");
  await expect(
    playerRow.getByRole("cell", { name: "14 / 18", exact: true }),
  ).toBeVisible();
  await expect(
    entrantRow.getByRole("cell", { name: "2 / 4", exact: true }),
  ).toBeVisible();
  await expect(table.getByRole("row").nth(1)).toContainText("Sample Player");
  await table
    .getByRole("button", { name: "Sort by greens in regulation, low to high" })
    .click();
  await expect(table.getByRole("row").nth(1)).toContainText("Sample Entrant");
  await expect(
    table.getByRole("columnheader", { name: /Sort by greens/ }),
  ).toHaveAttribute("aria-sort", "ascending");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: testInfo.outputPath("coach-performance-viewport.png"),
  });
  await page.screenshot({
    path: testInfo.outputPath("coach-performance.png"),
    fullPage: true,
  });

  await comparison.selectOption("proximity100");
  await expect(
    playerRow.getByRole("cell", { name: "14.0 ft", exact: true }),
  ).toBeVisible();
  await expect(
    playerRow.getByRole("cell", { name: "3", exact: true }),
  ).toBeVisible();
  await expect(table.getByRole("row").nth(1)).toContainText("Sample Player");
  await comparison.selectOption("upAndDown");
  await expect(
    playerRow.getByRole("cell", { name: "2 / 3", exact: true }),
  ).toBeVisible();
  await comparison.selectOption("threeOrBetter160");
  await expect(
    playerRow.getByRole("cell", { name: "66.7%", exact: true }),
  ).toBeVisible();
  await comparison.selectOption("gir");

  await period.selectOption("30");
  await expect(
    playerRow.getByRole("cell", { name: "7", exact: true }),
  ).toBeVisible();
  await player.click();
  const profile = page.getByRole("heading", {
    name: "Sample Player",
    exact: true,
  });
  await expect(profile).toBeFocused();
  await expect(kind).toHaveValue("practice");
  await expect(period).toHaveValue("30");
  await expect(
    page.getByLabel("Scoring summary").getByText("79.0", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Browse drills by skill" }),
  ).toHaveCount(0);
  const views = page.getByRole("navigation", { name: "Player profile views" });
  await period.selectOption("90");
  await views.getByRole("link", { name: "Practice", exact: true }).click();
  await expect(page).toHaveURL(/\/coach\/players\/[^/]+\/practice$/);
  await expect(
    page.getByRole("heading", { name: "Practice history" }),
  ).toBeVisible();
  await expect(period).toHaveCount(0);
  await views.getByRole("link", { name: "Round stats" }).click();
  await expect(period).toHaveValue("90");
  await page.getByRole("button", { name: "All players", exact: true }).click();
  await expect(player).toBeFocused();
  await expect(period).toHaveValue("30");
  await expect(comparison).toHaveValue("gir");

  await comparison.selectOption("scoringAverage");
  await page.getByRole("button", { name: "9 holes", exact: true }).click();
  await expect(averages.getByText("39.0", { exact: true })).toBeVisible();
  await expect(averages.getByText(/1 of \d+ players/)).toHaveCount(1);
  await expect(
    entrantRow.getByRole("cell", { name: "0", exact: true }),
  ).toBeVisible();
  await table
    .getByRole("button", { name: "Sort by scoring average, high to low" })
    .click();
  await expect(table.getByRole("row").nth(1)).toContainText("Sample Player");
  await expect(
    entrantRow.getByRole("cell", { name: "—", exact: true }).first(),
  ).toBeVisible();

  await page.setViewportSize({ width: 206, height: 780 });
  await period.selectOption("season");
  const comparisonTable = workspace.getByRole("region", {
    name: "Player comparison table",
  });
  await comparisonTable.focus();
  await expect(comparisonTable).toBeFocused();
  const horizontalOverflow = await comparisonTable.evaluate(
    (element) => element.scrollWidth > element.clientWidth,
  );
  if (horizontalOverflow) {
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(() => comparisonTable.evaluate((element) => element.scrollLeft))
      .toBeGreaterThan(0);
  }
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(206);
});
