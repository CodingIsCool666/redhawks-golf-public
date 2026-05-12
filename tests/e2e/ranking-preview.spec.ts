import { expect, test } from "@playwright/test";

test("coach reviews missing ranking evidence and checks the proposed audience", async ({
  page,
}, testInfo) => {
  const password = process.env.REDHAWKS_E2E_PASSWORD;
  if (!password)
    throw new Error("The emulator fixture password was not initialized.");
  await page.goto("/coach/overview");
  await page.getByLabel("Email", { exact: true }).fill("coach@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("link", { name: "Ranking preview" }).click();
  await expect(
    page.getByRole("heading", { name: "Ranking preview" }),
  ).toBeVisible();
  await expect(page.getByLabel("Proposed audience")).toHaveValue("coachOnly");
  await page.getByLabel("Proposed audience").selectOption("ownOnly");
  await page.getByLabel("Tournaments").uncheck();
  await page.getByLabel("Minimum rounds").fill("1");
  await page.getByRole("button", { name: "Calculate preview" }).click();

  const standings = page.getByRole("region", { name: "Preview standings" });
  await expect(
    standings.getByRole("heading", { name: "Preview standings" }),
  ).toBeFocused();
  await expect(standings.getByText(/Each player sees their own/)).toBeVisible();
  for (const description of [
    "Missing score slots",
    "Results awaiting confirmation",
    "Rounds missing a tee rating",
  ]) {
    const coverage = standings
      .getByRole("term")
      .filter({ hasText: description });
    await expect(coverage).toBeVisible();
    await expect(coverage.locator("..").getByRole("definition")).toHaveText(
      "1",
    );
  }
  const table = standings.getByRole("table");
  const ranked = table.getByRole("row").filter({
    has: page.getByRole("rowheader", { name: "Sample Entrant", exact: true }),
  });
  await expect(
    ranked.getByRole("cell", { name: "2.0", exact: true }),
  ).toBeVisible();
  await expect(
    ranked.getByRole("cell", { name: "1 / 1", exact: true }),
  ).toBeVisible();
  await expect(standings.getByRole("status")).toContainText(
    "Review the missing data before publication.",
  );
  const acknowledgment = standings.getByRole("checkbox", {
    name: "I reviewed the missing results and ratings in this preview.",
  });
  await acknowledgment.check();
  await expect(standings.getByRole("status")).toContainText(
    "Preview ready for coach review.",
  );
  await expect(
    standings.getByText("Current team visibility is “Coaches only”."),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("rankings-review.png"),
    fullPage: true,
  });
  await standings.getByRole("button", { name: "Check for changes" }).click();
  await expect(standings.getByRole("status")).toContainText(
    /Source records match this preview|The ranking source needs review/,
  );
  await page.getByLabel("Ranking metric").selectOption("grossMean");
  await expect(standings).toHaveCount(0);
  await page.getByRole("button", { name: "Calculate preview" }).click();
  await expect(
    ranked.getByRole("cell", { name: "77.0", exact: true }),
  ).toBeVisible();
  await expect(acknowledgment).not.toBeChecked();

  await page.setViewportSize({ width: 206, height: 780 });
  await page.getByText("Manage ranking access", { exact: true }).click();
  for (const name of ["Player visibility", "Proposed audience"]) {
    const control = page.getByRole("combobox", { name, exact: true });
    await expect(control).toBeVisible();
    const bounds = await control.boundingBox();
    if (!bounds) throw new Error(`The ${name} control is missing.`);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(206);
  }
  const rankingTable = standings.getByRole("region", {
    name: "Ranking preview table",
  });
  await rankingTable.focus();
  await expect(rankingTable).toBeFocused();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(206);

  await page.getByRole("button", { name: "Sign out" }).click();
  await page.goto("/player/home");
  await page.getByLabel("Email", { exact: true }).fill("player@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "My team" })).toBeVisible();
  await page.goto("/coach/rankings");
  await expect(
    page.getByRole("heading", { name: "Coach access required" }),
  ).toBeVisible();
  await expect(standings).toHaveCount(0);
});

test("coach reviews publication and confirms a durable snapshot", async ({
  page,
}, testInfo) => {
  const password = process.env.REDHAWKS_E2E_PASSWORD;
  if (!password)
    throw new Error("The emulator fixture password was not initialized.");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/coach/rankings");
  await page.getByLabel("Email", { exact: true }).fill("coach@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  if (testInfo.project.name === "chromium") {
    await expect(
      page.getByText("No active publication this season"),
    ).toBeVisible();
  } else {
    // The projects share a team. Use a different preview for the WebKit review.
    await page.getByLabel("Ranking metric").selectOption("grossMean");
  }
  await page.getByLabel("Tournaments").uncheck();
  await page.getByLabel("Minimum rounds").fill("11");
  await page.getByRole("button", { name: "Calculate preview" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "The minimum cannot exceed the ranking window.",
  );
  await page.getByLabel("Minimum rounds").fill("1");
  await page.getByRole("button", { name: "Calculate preview" }).click();

  const standings = page.getByRole("region", { name: "Preview standings" });
  const review = standings.getByRole("button", { name: "Review publication" });
  await expect(review).toBeDisabled();
  await standings.getByRole("checkbox").check();
  await review.focus();
  await review.press("Enter");

  const panel = standings.getByRole("region", { name: "Publish standings" });
  const title = panel.getByRole("heading", { name: "Publish standings" });
  const confirm = panel.getByRole("button", { name: "Confirm publication" });
  await expect(title).toBeFocused();
  await expect(title).toHaveCSS("outline-width", "3px");
  await expect(
    panel.getByText("Only coaches can see this snapshot."),
  ).toBeVisible();
  expect((await confirm.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  expect(
    (await standings.getByRole("columnheader", { name: "Rank" }).boundingBox())
      ?.width,
  ).toBeLessThanOrEqual(66);
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("publication-review.png"),
  });
  const viewport = page.viewportSize();
  if (testInfo.project.name === "webkit" && viewport) {
    await page.setViewportSize({ width: 320, height: 600 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await expect(confirm).toBeVisible();
    await page.setViewportSize(viewport);
  }

  await panel.getByRole("button", { name: "Keep preview" }).click();
  await expect(panel).toHaveCount(0);
  await expect(review).toBeFocused();
  // One test commits to the shared fixture. Both exercise the confirmation UI.
  if (testInfo.project.name !== "chromium") return;

  await review.click();
  await confirm.click();
  await expect(
    panel.getByText("Checking official scores and saving the snapshot…"),
  ).toBeVisible();
  await expect(
    standings.getByText("Ranking published", { exact: true }),
  ).toBeVisible();
  await expect(
    standings.getByText("Ranking published", { exact: true }),
  ).toBeFocused();
  await expect(
    page.getByLabel("Publication status").locator("time"),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("publication-success.png"),
  });
  await page.reload();
  await expect(
    page.getByLabel("Publication status").locator("time"),
  ).toBeVisible();
  await expect(page.getByLabel("Publication status")).toContainText(
    "Coaches only",
  );
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.goto("/player/home");
  await page.getByLabel("Email", { exact: true }).fill("player@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  const playerRanking = page.getByRole("region", { name: "Season ranking" });
  await expect(playerRanking).toContainText(
    "Season standings are visible to coaches.",
  );
  await expect(playerRanking.getByRole("table")).toHaveCount(0);
});
