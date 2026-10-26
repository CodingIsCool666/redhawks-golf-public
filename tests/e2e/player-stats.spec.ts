import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { practiceId } from "../fixtures/golf";

async function openPlayerStats(page: Page) {
  const password = process.env.REDHAWKS_E2E_PASSWORD;
  if (!password)
    throw new Error("The emulator fixture password was not initialized.");
  await page.goto("/player/stats");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill("player@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("players choose a skill and return to the same stats filters", async ({
  page,
}) => {
  await openPlayerStats(page);
  await page.clock.setFixedTime(new Date("2026-11-30T18:00:00Z"));
  const kind = page.getByRole("combobox", { name: "Round type" });
  const period = page.getByRole("combobox", { name: "Period" });
  const shortcuts = page.getByRole("navigation", {
    name: "Browse drills by skill",
  });
  await kind.selectOption("practice");
  await period.selectOption("30");
  for (const [length, label, category, title, avg] of [
    [18, "Approach", "approach", "Approach target", "79.0"],
    [9, "Short game", "shortGame", "Up-and-down test", "39.0"],
  ] as const) {
    const holes = page.getByRole("button", {
      name: length + " holes",
      exact: true,
    });
    await holes.click();
    const average = page
      .getByLabel("Scoring summary")
      .getByText(avg, { exact: true });
    await expect(average).toBeVisible();
    await expect(shortcuts.getByRole("link")).toHaveCount(2);
    const link = shortcuts.getByRole("link", { name: label + " drills" });
    const path = "/player/practice/library?skill=" + category;
    await expect(link).toHaveAttribute("href", path);
    await link.focus();
    await link.press("Enter");
    await expect(page).toHaveURL(path);
    await expect(
      page.getByRole("searchbox", { name: "Search drills" }),
    ).toHaveValue(label);
    await expect(
      page.getByRole("link", { name: title, exact: true }),
    ).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL("/player/stats");
    await expect(kind).toHaveValue("practice");
    await expect(period).toHaveValue("30");
    await expect(holes).toHaveAttribute("aria-pressed", "true");
    await expect(average).toBeVisible();
  }
  await shortcuts.getByRole("link", { name: "Short game drills" }).click();
  await page
    .getByRole("navigation", { name: "Player workspace" })
    .getByRole("link", { name: "Stats", exact: true })
    .click();
  await expect(kind).toHaveValue("tournament");
  await expect(period).toHaveValue("season");
});

test("player stats filter every measure and expose chart values in a table", async ({
  page,
}, testInfo) => {
  await openPlayerStats(page);

  const roundType = page.getByRole("combobox", { name: "Round type" });
  const period = page.getByRole("combobox", { name: "Period" });
  await expect(roundType).toHaveValue("tournament");
  await expect(period).toHaveValue("season");
  await page.clock.setFixedTime(new Date("2026-11-30T18:00:00Z"));
  await roundType.selectOption("practice");

  const summary = page.getByLabel("Scoring summary");
  await expect(summary.getByText("81.7", { exact: true })).toBeVisible();
  await expect(summary.getByText("10", { exact: true })).toBeVisible();
  const distribution = page.getByRole("region", { name: "Score distribution" });
  await expect(
    distribution.getByText("18 of 180 holes have scores against par"),
  ).toBeVisible();
  await expect(distribution.getByText("14", { exact: true })).toBeVisible();
  await expect(distribution.getByText("0", { exact: true })).toHaveCount(2);
  await expect(
    page.getByText("18 of 180 holes recorded").first(),
  ).toBeVisible();

  const trend = page.getByRole("region", { name: "Scoring trend" });
  const plot = trend.getByRole("application", { name: "Strokes by round" });
  await expect(plot).toBeVisible();
  await expect(
    trend.getByText("Last five averaged 77.6 strokes."),
  ).toBeVisible();
  await plot.focus();
  await expect(plot).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(plot).toBeFocused();
  await period.focus();

  const recent = page.getByRole("region", { name: "Recent scores" });
  await expect(
    recent.getByRole("row", { name: "Nov 29, 2026 75 77.6" }),
  ).toBeVisible();
  await recent.getByRole("button", { name: "Show all 10 scores" }).click();
  await expect(
    recent.getByRole("row", { name: "Sep 20, 2026 90 —" }),
  ).toBeVisible();
  await recent.getByRole("button", { name: "Show latest eight" }).click();
  await expect(recent.getByRole("row")).toHaveCount(9);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: testInfo.outputPath("player-stats.png"),
    fullPage: true,
  });
  await page.screenshot({
    path: testInfo.outputPath("player-stats-viewport.png"),
  });
  await trend.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("player-stats-trend-viewport.png"),
  });

  const shortGame = page.getByRole("region", {
    name: "Short game",
    exact: true,
  });
  await expect(shortGame.getByText("14.0 ft", { exact: true })).toBeVisible();
  await expect(
    shortGame.getByText("2 of 3 chances", { exact: true }),
  ).toHaveCount(2);
  await shortGame.getByText("Round-by-round trend", { exact: true }).click();
  await shortGame
    .getByRole("combobox", { name: "Measure" })
    .selectOption("proximity100");
  await expect(
    shortGame.getByRole("application", { name: "100-yard proximity by round" }),
  ).toBeVisible();
  const shots = shortGame.getByRole("table", {
    name: "100-yard proximity by round",
  });
  await expect(
    shots.getByRole("row", { name: "Nov 29, 2026 12.0 ft 1 recorded shot" }),
  ).toBeVisible();
  await expect(
    shots.getByRole("row", { name: "Nov 23, 2026 15.0 ft 2 recorded shots" }),
  ).toBeVisible();
  await shortGame.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("short-game-trend.png"),
  });
  await shortGame.getByText("Round-by-round trend", { exact: true }).click();

  await period.selectOption("30");
  await expect(summary.getByText("79.0", { exact: true })).toBeVisible();
  await expect(summary.getByText("7", { exact: true })).toBeVisible();
  await expect(
    distribution.getByText("18 of 126 holes have scores against par"),
  ).toBeVisible();
  await expect(recent.getByRole("row")).toHaveCount(8);
  await expect(
    recent.getByRole("row", { name: "Nov 1, 2026 84 —" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "9 holes", exact: true }).click();
  await expect(summary.getByText("39.0", { exact: true })).toBeVisible();
  await expect(summary.getByText("1", { exact: true })).toBeVisible();
  await expect(
    trend.getByText("A trend appears after two scores in this view."),
  ).toBeVisible();
  await expect(
    distribution.getByText(/Hole-by-hole scorecards are needed/),
  ).toBeVisible();
  await expect(page.getByText("No sample", { exact: true })).toHaveCount(6);
  await roundType.selectOption("qualifier");
  await expect(page.getByText("No 9-hole rounds in this view.")).toBeVisible();
  await expect(summary).toHaveCount(0);
  const practice = page.getByRole("button", { name: "View practice stats" });
  await practice.focus();
  await practice.press("Enter");
  await expect(roundType).toBeFocused();
  await expect(roundType).toHaveValue("practice");
  await expect(period).toHaveValue("30");
  await expect(summary.getByText("39.0", { exact: true })).toBeVisible();

  await page.setViewportSize({ width: 206, height: 780 });
  await page.addStyleTag({ content: ":root { font-size: 125%; }" });
  await page.getByRole("button", { name: "18 holes", exact: true }).click();
  await expect(summary.getByText("79.0", { exact: true })).toBeVisible();
  await shortGame.getByText("Round-by-round trend", { exact: true }).click();
  await shortGame
    .getByRole("combobox", { name: "Measure" })
    .selectOption("threeOrBetter160");
  await expect(
    shortGame.getByRole("table", {
      name: "3 or better inside 160 yards by round",
    }),
  ).toBeVisible();
  await expect
    .poll(() =>
      shortGame.evaluate((card) => card.scrollWidth - card.clientWidth),
    )
    .toBe(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(206);
});

test("Home keeps 9 and 18 hole practice scores separate and opens the matching stats", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await openPlayerStats(page);
  const tabs = page.getByRole("navigation", { name: "Player workspace" });
  const home = tabs.getByRole("link", { name: "Home", exact: true });
  const kind = page.getByRole("combobox", { name: "Round type" });
  await expect(kind).toHaveValue("tournament");
  await home.click();
  const practice = page.getByRole("region", {
    name: "Practice stats",
    exact: true,
  });
  const nine = practice.getByRole("link", { name: /^9 holes/ });
  const eighteen = practice.getByRole("link", { name: /^18 holes/ });
  await expect(nine).toHaveAccessibleName("9 holes · View practice stats");
  await expect(nine).toHaveAccessibleDescription(/Nov 29, 2026 · 39 strokes/);
  await expect(practice.locator("time")).toHaveCount(6);
  await expect(eighteen).toHaveAccessibleDescription(
    /80 strokes.*78 strokes.*76 strokes.*79 strokes.*Latest score, Nov 29, 2026 · 75 strokes/,
  );
  await practice.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("home-practice-stats.png"),
  });
  for (const [link, length, average] of [
    [nine, 9, "39.0"],
    [eighteen, 18, "81.7"],
  ] as const) {
    await link.focus();
    await link.press("Enter");
    await expect(kind).toHaveValue("practice");
    await expect(
      page.getByRole("button", { name: length + " holes", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.getByLabel("Scoring summary").getByText(average, { exact: true }),
    ).toBeVisible();
    await home.click();
  }
  await tabs.getByRole("link", { name: "Stats", exact: true }).click();
  await expect(kind).toHaveValue("tournament");
  await expect(
    page.getByRole("button", { name: "18 holes", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await home.click();
  await expect(practice).toBeVisible();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(practice).toHaveCount(0);
});

test("switching player tabs restores the heading and the primary action", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 580 });
  await openPlayerStats(page);
  await page
    .getByRole("combobox", { name: "Round type" })
    .selectOption("practice");
  await expect(page.getByLabel("Scoring summary")).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Player workspace" });
  for (const tab of ["Home", "Rounds"]) {
    if (tab === "Rounds") {
      await expect(
        page
          .getByRole("region", { name: "Recent practice scores" })
          .getByRole("listitem")
          .first(),
      ).toBeVisible();
    }
    await expect
      .poll(() =>
        page.evaluate(() => {
          window.scrollTo(0, document.body.scrollHeight);
          return window.scrollY;
        }),
      )
      .toBeGreaterThan(50);
    await tabs.getByRole("link", { name: tab, exact: true }).click();
    await expect(page.getByRole("main")).toBeFocused();
    if (tab === "Home") {
      await expect(
        page.getByRole("heading", { name: "My team", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Practice", exact: true }),
      ).toBeInViewport();
      await expect(
        page.getByRole("link", { name: "Open practice" }),
      ).toBeInViewport();
    } else {
      await expect(
        page.getByRole("heading", { name: "Rounds", exact: true }),
      ).toBeInViewport();
    }
    const log = page.getByRole("link", { name: "Log a round" });
    await expect(log).toBeInViewport();
    await expect
      .poll(() =>
        log.evaluate((el) => {
          const box = el.getBoundingClientRect();
          return el.contains(
            document.elementFromPoint(
              box.x + box.width / 2,
              box.y + box.height / 2,
            ),
          );
        }),
      )
      .toBe(true);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  }
});

test("a saved scorecard shows the total above the hole scores on narrow screens", async ({
  page,
}, testInfo) => {
  await openPlayerStats(page);
  await expect(page.getByRole("heading", { name: "My stats" })).toBeVisible();
  await page.goto("/player/rounds/" + practiceId(107));
  const total = page.getByText("76", { exact: true });
  const holes = page.getByRole("table", { name: "Hole scores" });

  for (const width of [206, 320, 402]) {
    await page.setViewportSize({ width, height: 874 });
    await expect(total).toBeVisible();
    await expect(holes.getByRole("rowheader", { name: "18" })).toBeVisible();
    const [score, table] = await Promise.all([
      total.boundingBox(),
      holes.boundingBox(),
    ]);
    if (!score || !table) throw new Error("The saved scorecard is missing.");
    expect(score.y + score.height).toBeLessThan(table.y);
    expect(table.x + table.width).toBeLessThanOrEqual(width);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await page.screenshot({ path: testInfo.outputPath("saved-scorecard.png") });
});

test.describe("optional trend chart", () => {
  test.use({ serviceWorkers: "block" });

  test("scores stay available when the chart chunk fails to load", async ({
    page,
  }, testInfo) => {
    const releaseChart = Promise.withResolvers<void>();
    await page.route("**/assets/ScoreTrendChart-*.js", async (route) => {
      await releaseChart.promise;
      await route.abort();
    });
    try {
      await openPlayerStats(page);
      await page
        .getByRole("combobox", { name: "Round type" })
        .selectOption("practice");
      await expect(page.getByText("Loading chart…")).toBeVisible();
      await expect(
        page.getByRole("region", { name: "Recent scores" }),
      ).toBeVisible();
    } finally {
      releaseChart.resolve();
    }
    await expect(page.getByRole("alert")).toHaveText(
      "The chart couldn’t be loaded. See Recent scores for round values.",
    );
    await expect(
      page.getByRole("row", { name: "Nov 29, 2026 75 77.6" }),
    ).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("player-stats-chart-unavailable.png"),
      fullPage: true,
    });
  });
});
