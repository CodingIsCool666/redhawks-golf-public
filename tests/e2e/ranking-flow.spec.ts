import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { doc, writeBatch } from "firebase/firestore";
import { officialRoundId } from "../../src/domain/golf/values";
import { seedRankingFixture } from "./rankingFixture";

const eventId = "ranking-example-qualifier";
const roundId = "ranking-example-round-1";
const playerId = "demo-player";
const slotId = officialRoundId(eventId, roundId, playerId);
const entriesPath = `/coach/events/${eventId}/rounds/${roundId}/entries`;
const listenerChannel = /\/Listen\/channel(?:\?|$)/;

test("E04 ranks coach-confirmed cards and shows only the published audience", async ({
  page: coach,
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(90_000);
  const password = process.env.REDHAWKS_E2E_PASSWORD;
  if (!password)
    throw new Error("The emulator fixture password was not initialized.");
  await resetQualifierFixture();
  await coach.emulateMedia({ reducedMotion: "reduce" });
  await coach.goto(entriesPath);
  await signIn(coach, "coach@example.test", password);
  await coach.getByRole("button", { name: "Create missing slots" }).click();
  const slots = coach.getByRole("region", { name: "Score slots" });
  await expect(slots.getByText("Slot missing", { exact: true })).toHaveCount(0);
  await expect(slots.getByText("Result pending", { exact: true })).toHaveCount(
    1,
  );

  const context = await browser.newContext({
    baseURL,
    viewport: coach.viewportSize() ?? undefined,
    reducedMotion: "reduce",
    isMobile: testInfo.project.name === "ranking-webkit",
    hasTouch: testInfo.project.name === "ranking-webkit",
  });
  try {
    const player = await context.newPage();
    await player.goto("/player/rounds/" + slotId);
    await signIn(player, "player@example.test", password);
    await player.getByRole("button", { name: "Log my scorecard" }).click();
    await player.getByRole("spinbutton", { name: "Total strokes" }).fill("74");
    await player.getByRole("button", { name: "Review round" }).click();
    await player.route(listenerChannel, (route) => route.abort());
    try {
      await player.getByRole("button", { name: "Save my scorecard" }).click();
      await expect(
        player.getByText("Scorecard saved to the team"),
      ).toBeVisible();
    } finally {
      await player.unroute(listenerChannel);
    }
    await expect(player.getByText("Awaiting coach result")).toBeVisible();

    await coach.bringToFront();
    await coach.getByRole("button", { name: "Enter results" }).click();
    await expect(coach.getByText("Player scorecard 74")).toBeVisible();
    await coach
      .getByRole("combobox", { name: "Outcome for Sample Player" })
      .selectOption("completed");
    const total = coach.getByRole("spinbutton", {
      name: "Gross strokes for Sample Player",
    });
    await expect(total).toHaveValue("");
    await total.fill("76");
    await coach.getByRole("button", { name: "Review results" }).click();
    await expect(
      coach
        .getByRole("list", { name: "Results to confirm" })
        .getByText("76 strokes"),
    ).toBeVisible();
    await confirmWithInterruptedRefresh(
      coach,
      slots,
      testInfo.project.name === "ranking-chromium",
    );

    await coach
      .getByRole("navigation", { name: "Coach workspace" })
      .getByRole("link", { name: "Performance" })
      .click();
    await coach.getByRole("link", { name: "Ranking preview" }).click();
    await changeVisibility(coach, "team");
    const preview = await calculate(coach, "team");
    const rating = preview
      .getByRole("term")
      .filter({ hasText: "Rounds missing a tee rating" });
    await expect(rating.locator("..").getByRole("definition")).toHaveText("1");
    const table = preview.getByRole("table", { name: "Coach ranking preview" });
    for (const name of ["Sample Entrant", "Sample Player"])
      await expectTie(table, name);
    await expect(
      preview.getByRole("button", { name: "Review publication" }),
    ).toBeDisabled();
    await publish(preview);

    await player.bringToFront();
    await player
      .getByRole("main")
      .getByRole("link", { name: "Rounds", exact: true })
      .click();
    const nav = player.getByRole("navigation", { name: "Player workspace" });
    const teamLink = nav.getByRole("link", { name: "Team", exact: true });
    await expect(teamLink).toHaveAttribute("href", "/player/team");
    await teamLink.click();
    await expect(player).toHaveURL(/\/player\/team$/);
    const ranking = player.getByRole("region", { name: "Season ranking" });
    await expect(ranking).toContainText("1 of 1 eligible rounds used");
    await expect(
      ranking.getByText("Your rank (tied)", { exact: true }),
    ).toBeVisible();
    await expect(ranking.locator("time")).toHaveCount(2);
    const board = ranking.getByRole("table", {
      name: "Current published team standings",
    });
    await expect(board).toBeVisible();
    await expectTie(board, "Sample Entrant");
    await expectTie(board, "Sample Player You");
    const disclosure = ranking.getByText("Ranking rules", { exact: true });
    await disclosure.focus();
    await disclosure.press("Enter");
    await expect(disclosure).toBeFocused();
    await expect(ranking.getByText(/18-hole qualifier results/)).toBeVisible();
    await disclosure.press("Enter");
    await expect(board).toBeVisible();
    await player.screenshot({ path: testInfo.outputPath("e04-team-rank.png") });
    if (testInfo.project.name === "ranking-webkit") {
      await player.setViewportSize({ width: 320, height: 620 });
      expect((await teamLink.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      expect(
        await player.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await expect(
        board.getByRole("rowheader", { name: "Sample Entrant" }),
      ).toBeVisible();
      await player.evaluate(() =>
        window.scrollTo(0, document.documentElement.scrollHeight),
      );
      await expect
        .poll(async () => {
          const finalRow = await board.getByRole("row").last().boundingBox();
          const navigation = await nav.boundingBox();
          return Boolean(
            finalRow &&
            navigation &&
            finalRow.y >= 0 &&
            finalRow.y + finalRow.height <= navigation.y,
          );
        })
        .toBe(true);
      await player.screenshot({
        path: testInfo.outputPath("e04-narrow-rank.png"),
      });
    }

    await coach.bringToFront();
    await changeVisibility(coach, "ownOnly");
    await publish(await calculate(coach, "ownOnly"));
    await player.bringToFront();
    await nav.getByRole("link", { name: "Home", exact: true }).click();
    await expect(
      player.getByRole("heading", { name: "My team" }),
    ).toBeVisible();
    await teamLink.click();
    await expect(ranking).toContainText("1 of 1 eligible rounds used");
    await expect(ranking).toContainText(
      "Your ranking is visible to you and your coaches.",
    );
    await expect(ranking.getByText("Your rank", { exact: true })).toBeVisible();
    await expect(
      ranking.getByText("Your rank (tied)", { exact: true }),
    ).toHaveCount(0);
    await expect(ranking.getByRole("table")).toHaveCount(0);
    await expect(
      ranking.getByText("Sample Entrant", { exact: true }),
    ).toHaveCount(0);
  } finally {
    await context.close();
  }
});

async function confirmWithInterruptedRefresh(
  coach: Page,
  slots: Locator,
  failFirstRead: boolean,
) {
  const commit = /\/documents:commit(?:\?|$)/;
  const read = /\/documents:batchGet(?:\?|$)/;
  let resultWrites = 0;
  let failedRead = false;
  await coach.route(listenerChannel, (route) => route.abort());
  if (failFirstRead) {
    await coach.route(commit, (route) => {
      if (route.request().postData()?.includes('"resultRevision"'))
        resultWrites += 1;
      return route.continue();
    });
    await coach.route(read, (route) => {
      if (!resultWrites || failedRead) return route.continue();
      failedRead = true;
      return route.fulfill({
        status: 403,
        json: {
          error: {
            status: "PERMISSION_DENIED",
            message: "Synthetic read failure",
          },
        },
      });
    });
  }
  try {
    await coach.getByRole("button", { name: "Confirm 1 result" }).click();
    if (failFirstRead) {
      await expect(coach.getByRole("status")).toHaveText(
        "1 of 1 results confirmed.",
      );
      await expect(coach.getByRole("alert")).toHaveText(
        "The score slots couldn’t load.",
      );
      await coach.getByRole("button", { name: "Reload score slots" }).click();
    }
    await expect(
      slots.getByText("Score confirmed · 76", { exact: true }),
    ).toHaveCount(2);
    if (failFirstRead) expect(resultWrites).toBe(1);
  } finally {
    const routes = failFirstRead
      ? [listenerChannel, commit, read]
      : [listenerChannel];
    await Promise.all(routes.map((url) => coach.unroute(url)));
  }
}

async function resetQualifierFixture() {
  if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080")
    throw new Error("Run ranking tests against the local Firebase emulator.");
  const environment = await initializeTestEnvironment({
    projectId: "demo-redhawks-golf",
    firestore: { host: "127.0.0.1", port: 8080 },
  });
  try {
    await environment.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      const team = doc(db, "teams", "demo-team");
      const batch = writeBatch(db);
      seedRankingFixture(batch, team);
      batch.delete(doc(team, "rounds", slotId));
      await batch.commit();
    });
  } finally {
    await environment.cleanup();
  }
}

async function signIn(page: Page, address: string, password: string) {
  await page.getByLabel("Email", { exact: true }).fill(address);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function changeVisibility(page: Page, visibility: "team" | "ownOnly") {
  const summary = page.getByText("Manage ranking access", { exact: true });
  if (!(await summary.evaluate((node) => node.closest("details")?.open)))
    await summary.click();
  const field = page.getByLabel("Player visibility");
  await field.selectOption(visibility);
  await page.getByRole("button", { name: "Review visibility change" }).click();
  await page.route(listenerChannel, (route) => route.abort());
  try {
    await page
      .getByRole("button", { name: "Confirm change", exact: true })
      .click();
    await expect(
      page.getByText("Visibility updated.", { exact: true }),
    ).toBeVisible();
    await expect(field).toBeEnabled();
    await expect(field).toHaveValue(visibility);
    await expect(
      page.getByRole("group", { name: "Publication status" }),
    ).toContainText("No active publication this season");
  } finally {
    await page.unroute(listenerChannel);
  }
}

async function calculate(page: Page, visibility: "team" | "ownOnly") {
  await page.getByLabel("Proposed audience").selectOption(visibility);
  await page.getByLabel("Tournaments").uncheck();
  await page.getByLabel("Minimum rounds").fill("1");
  await page
    .getByRole("button", { name: /Calculate preview|Recalculate preview/i })
    .click();
  return page.getByRole("region", { name: "Preview standings" });
}

async function publish(standings: Locator) {
  await standings.getByRole("checkbox").check();
  await standings.getByRole("button", { name: "Review publication" }).click();
  await standings.getByRole("button", { name: "Confirm publication" }).click();
  await expect(
    standings.getByText("Ranking published", { exact: true }),
  ).toBeVisible();
}

async function expectTie(table: Locator, name: string) {
  const row = table.getByRole("rowheader", { name, exact: true }).locator("..");
  // The narrow layout repeats the column heading inside the cell for sighted readers.
  const rank = row.getByRole("cell").first();
  await expect(rank).toBeVisible();
  await expect(rank).toHaveAccessibleName("1");
  await expect(
    row.getByRole("cell", { name: "2.0", exact: true }),
  ).toBeVisible();
}
