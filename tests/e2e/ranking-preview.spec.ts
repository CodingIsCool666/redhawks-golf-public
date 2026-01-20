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
