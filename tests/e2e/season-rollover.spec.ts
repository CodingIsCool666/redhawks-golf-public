import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { doc, getDocFromServer, writeBatch } from "firebase/firestore";
import type { DocumentData } from "firebase/firestore";
import { z } from "zod";
import { practiceId } from "../fixtures/golf";

const previousSeason = "fall-2026";
const seasonName = "Winter Golf Season";

async function signIn(page: Page, role: "coach" | "player", path: string) {
  const password = process.env.REDHAWKS_E2E_PASSWORD;
  if (!password)
    throw new Error("The emulator fixture password was not initialized.");
  await page.goto(path);
  await page.getByLabel("Email", { exact: true }).fill(`${role}@example.test`);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test("E12 rolls over the active season and keeps the archived score read-only", async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(120_000);
  if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080")
    throw new Error("Use the local emulator fixtures.");
  const environment = await initializeTestEnvironment({
    projectId: "demo-redhawks-golf",
    firestore: { host: "127.0.0.1", port: 8080 },
  });
  const original: {
    data?: {
      teamData: DocumentData;
      seasonData: DocumentData;
      rankingData: DocumentData | undefined;
    };
  } = {};
  await environment.withSecurityRulesDisabled(async (context) => {
    const team = doc(context.firestore(), "teams", "demo-team");
    const [active, season, ranking] = await Promise.all([
      getDocFromServer(team),
      getDocFromServer(doc(team, "seasons", previousSeason)),
      getDocFromServer(doc(team, "rankingState", previousSeason)),
    ]);
    const teamData = active.data();
    const seasonData = season.data();
    if (
      teamData?.activeSeasonId !== previousSeason ||
      seasonData?.status !== "active"
    )
      throw new Error("The rollover needs the normal fictional Fall season.");
    original.data = { teamData, seasonData, rankingData: ranking.data() };
  });
  const snapshot = original.data;
  if (!snapshot) throw new Error("The initial season snapshot is unavailable.");
  const playerContext = await browser.newContext({ baseURL });
  const player = await playerContext.newPage();
  const archivedRound = `/player/rounds/${practiceId(100)}`;
  try {
    await signIn(player, "player", "/player/home");
    await expect(
      player.getByRole("heading", { name: "My team" }),
    ).toBeVisible();
    await player.goto("/coach/settings/seasons");
    await expect(
      player.getByRole("heading", { name: "Coach access required" }),
    ).toBeVisible();
    await player.goto("/player/rounds");
    await expect(player.locator(`a[href="${archivedRound}"]`)).toBeVisible();
    await player.getByRole("link", { name: "Settings", exact: true }).click();
    await expect(
      player.getByRole("heading", { name: "Settings", exact: true }),
    ).toBeVisible();

    await signIn(page, "coach", "/coach/settings");
    await page.getByRole("link", { name: "Manage seasons" }).click();
    const current = page.getByRole("region", { name: "Current season" });
    await expect(current).toContainText("Fall 2026");
    await page.setViewportSize({ width: 320, height: 740 });
    await current.getByRole("button", { name: "Edit dates" }).click();
    const originalStart = await current.getByLabel("Start date").inputValue();
    const originalEnd = await current.getByLabel("End date").inputValue();
    await current.getByLabel("Start date").fill("2026-08-01");
    await current.getByLabel("End date").fill("2026-12-31");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await current.getByRole("button", { name: "Save dates" }).click();
    await expect(page.getByText("Season dates updated.")).toBeVisible();
    await page.reload();
    await current.getByRole("button", { name: "Edit dates" }).click();
    await expect(current.getByLabel("Start date")).toHaveValue("2026-08-01");
    await expect(current.getByLabel("End date")).toHaveValue("2026-12-31");
    await current.getByLabel("Start date").fill(originalStart);
    await current.getByLabel("End date").fill(originalEnd);
    await current.getByRole("button", { name: "Save dates" }).click();
    await expect(page.getByText("Season dates updated.")).toBeVisible();
    for (const viewport of [
      { width: 206, height: 700 },
      { width: 320, height: 780 },
      { width: 402, height: 874 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      const fit = await page
        .getByRole("region", { name: "Start a new season" })
        .evaluate((region) => {
          const fields = [...region.querySelectorAll("input,button")].map(
            (control) => control.getBoundingClientRect(),
          );
          const edge = region.getBoundingClientRect();
          return {
            overflow:
              document.documentElement.scrollWidth -
              document.documentElement.clientWidth,
            fits: fields.every(
              (field) =>
                field.left >= edge.left &&
                field.right <= edge.right &&
                field.height >= 44,
            ),
          };
        });
      expect(fit).toEqual({ overflow: 0, fits: true });
      await page.screenshot({
        path: testInfo.outputPath(`seasons-${viewport.width}.png`),
        fullPage: true,
      });
    }
    await page.getByLabel("Season name", { exact: true }).fill(seasonName);
    await page.getByLabel("Start date", { exact: true }).fill("2026-12-18");
    await page.getByLabel("End date", { exact: true }).fill("2027-02-28");
    await page.getByRole("button", { name: "Review season" }).click();
    await expect(page.getByRole("alert")).toContainText("avoid overlapping");
    await page.getByLabel("Start date", { exact: true }).fill("2026-12-19");
    await page.getByRole("button", { name: "Review season" }).click();
    const review = page.getByRole("region", { name: "Review season" });
    await expect(review.getByRole("heading")).toBeFocused();
    await expect(review).toContainText("Fall 2026");
    await page.keyboard.press("Tab");
    await expect(
      review.getByRole("button", { name: "Start season" }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(
      review.getByRole("button", { name: "Edit details" }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByLabel("Season name", { exact: true })).toBeFocused();
    await expect(page.getByLabel("Season name", { exact: true })).toHaveValue(
      seasonName,
    );
    await page.getByRole("button", { name: "Review season" }).click();
    await page.screenshot({
      path: testInfo.outputPath("season-review.png"),
      fullPage: true,
    });
    await review
      .getByRole("button", { name: "Start season", exact: true })
      .click();
    await expect(
      page.getByText(`${seasonName} started. Fall 2026 was archived.`),
    ).toBeVisible({ timeout: 30_000 });
    await expect(current).toContainText(seasonName);
    await expect(
      page
        .getByRole("region", { name: "Other seasons" })
        .getByText("Archived", { exact: true }),
    ).toBeVisible();

    await player
      .getByRole("navigation", { name: "Player workspace" })
      .getByRole("link", { name: "Rounds" })
      .click();
    await expect(
      player.getByText("No practice rounds saved this season."),
    ).toBeVisible();
    await expect(player.locator(`a[href="${archivedRound}"]`)).toHaveCount(0);
    await player
      .getByRole("navigation", { name: "Player workspace" })
      .getByRole("link", { name: "Home", exact: true })
      .click();
    const recent = player.getByRole("region", {
      name: "Recent practice scores",
    });
    await expect(
      recent.getByText("Your saved practice scores will appear here."),
    ).toBeVisible();
    await expect(recent.getByRole("listitem")).toHaveCount(0);
    await recent.getByRole("link", { name: "View practice stats" }).click();
    await expect(
      player.getByRole("combobox", { name: "Round type" }),
    ).toHaveValue("practice");
    await expect(
      player.getByText("No 18-hole rounds in this view."),
    ).toBeVisible();
    await player
      .getByRole("navigation", { name: "Player workspace" })
      .getByRole("link", { name: "Rounds" })
      .click();
    const filters = player.getByRole("button", { name: /Filter rounds/ });
    await filters.click();
    const season = player.getByRole("combobox", {
      name: "Season",
      exact: true,
    });
    const kind = player.getByRole("combobox", { name: "Round type" });
    await season.selectOption(previousSeason);
    await kind.selectOption("practice");
    await expect(player.getByText(/Read-only season/)).toBeVisible();
    await expect(
      player.getByRole("region", { name: "Assigned rounds" }),
    ).toHaveCount(0);
    await expect(season).toHaveValue(previousSeason);
    await player.locator(`a[href^="${archivedRound}?"]`).click();
    await expect(
      player.getByText("Saved to the team", { exact: true }),
    ).toBeVisible();
    await expect(
      player.getByRole("button", { name: "Edit score" }),
    ).toHaveCount(0);
    await player.locator(".entry-back").click();
    await expect(filters).toContainText("Fall 2026");
    await expect(filters).toContainText("Practice");
    await filters.click();
    await player.getByRole("button", { name: "Reset filters" }).click();
    await expect(filters).toBeFocused();
    await expect(filters).toContainText(seasonName);
    await expect(
      player.getByText("No practice rounds saved this season."),
    ).toBeVisible();
    await player.goto(archivedRound);
    await expect(
      player.getByText("Saved to the team", { exact: true }),
    ).toBeVisible();
    await expect(
      player.getByRole("button", { name: "Edit score", exact: true }),
    ).toHaveCount(0);
    await environment.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      const team = doc(db, "teams", "demo-team");
      expect(
        (await getDocFromServer(doc(team, "seasons", previousSeason))).get(
          "status",
        ),
      ).toBe("archived");
      expect(
        (await getDocFromServer(doc(team, "rounds", practiceId(100)))).get(
          "seasonId",
        ),
      ).toBe(previousSeason);
    });
  } finally {
    await playerContext.close();
    try {
      await environment.withSecurityRulesDisabled(async (context) => {
        const db = context.firestore();
        const team = doc(db, "teams", "demo-team");
        const active = (await getDocFromServer(team)).get("activeSeasonId");
        if (active === previousSeason) return;
        const id = z.uuid().parse(active);
        const newSeason = doc(team, "seasons", id);
        if ((await getDocFromServer(newSeason)).get("name") !== seasonName)
          throw new Error("The active season is outside this test fixture.");
        const restore = writeBatch(db);
        restore.set(team, snapshot.teamData);
        restore.set(doc(team, "seasons", previousSeason), snapshot.seasonData);
        const oldPointer = doc(team, "rankingState", previousSeason);
        if (snapshot.rankingData) restore.set(oldPointer, snapshot.rankingData);
        else restore.delete(oldPointer);
        restore.delete(newSeason);
        restore.delete(doc(team, "rankingState", id));
        await restore.commit();
      });
    } finally {
      await environment.cleanup();
    }
  }
});
