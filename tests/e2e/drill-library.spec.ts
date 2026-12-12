import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

async function expectNoPageOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

test("coach can create, revise and archive a drill with its original protocol intact", async ({
  page,
}, testInfo) => {
  const password = process.env.REDHAWKS_E2E_PASSWORD;
  if (!password)
    throw new Error("The emulator fixture password was not initialized.");
  const phone = testInfo.project.name === "webkit";
  const name = phone
    ? "Practice green putting circuit"
    : "Short-range putting circuit";
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/coach/practice");
  await page.getByLabel("Email", { exact: true }).fill("coach@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: "Drill library" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Practice", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  const sample = page.getByRole("button", {
    name: "Three-foot putting circle Putting",
  });
  await expect(sample).toBeVisible();
  await expectNoPageOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath("drill-directory.png"),
    fullPage: true,
  });

  await sample.focus();
  await sample.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Three-foot putting circle" }),
  ).toBeFocused();
  await expect(page.getByText("18 of 20", { exact: true })).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("sample-protocol.png"),
    fullPage: true,
  });

  if (phone) {
    await page.setViewportSize({ width: 320, height: 620 });
    await expectNoPageOverflow(page);
    await expect(sample).toBeHidden();
    await expect(
      page.getByRole("button", { name: "New drill", exact: true }),
    ).toBeHidden();
    await page.screenshot({
      path: testInfo.outputPath("narrow-protocol.png"),
      fullPage: true,
    });
    await page.getByRole("button", { name: "All drills" }).click();
    await expect(sample).toBeFocused();
  }
  await page.getByRole("button", { name: "New drill", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "New drill", exact: true }),
  ).toBeFocused();
  await page.getByLabel("Drill name").fill(name);
  await page
    .getByLabel("Setup", { exact: true })
    .fill("Mark a spot four feet from the hole.");
  await page
    .getByLabel("Instructions and scoring")
    .fill("Hit ten putts from the mark. Count each make.");
  await page.getByLabel("Minutes (optional)").fill("12");
  await page.getByLabel("Number of attempts").fill("10");
  const target = page.getByLabel("Target successes (optional)");
  await target.fill("11");
  await page.getByRole("button", { name: "Save drill", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "The target cannot exceed the number of attempts.",
  );
  await expect(target).toBeFocused();
  await expect(target).toHaveAttribute("aria-invalid", "true");
  await target.fill("7");
  await expectNoPageOverflow(page);
  await page.getByRole("button", { name: "Save drill", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Version 1 saved." }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await expect(page.getByText("7 of 10", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "New version", exact: true }).click();
  await expect(page.getByLabel("Number of attempts")).toHaveValue("10");
  await page.getByRole("button", { name: "Save new version" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Change at least one field to save a new version.",
  );
  await page.getByLabel("Scoring method").selectOption("strokeCount");
  await expect(page.getByLabel("Number of attempts")).toBeHidden();
  await page
    .getByLabel("Instructions and scoring")
    .fill("Hole out all ten balls. Count every stroke.");
  await page.getByLabel("Maximum strokes (optional)").fill("23");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expectNoPageOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath("drill-revision.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Save new version" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Version 2 saved." }),
  ).toBeVisible();
  await expect(page.getByText("23 or fewer", { exact: true })).toBeVisible();

  await page.getByText("Version history", { exact: true }).click();
  await page.getByText("Version 1", { exact: true }).click();
  await expect(page.getByText("7 of 10", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Hit ten putts from the mark. Count each make."),
  ).toBeVisible();
  await expectNoPageOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath("drill-history.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Archive drill" }).click();
  await expect(
    page.getByRole("heading", { name: "Archive this drill?" }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Archive drill" }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Archive drill" }).click();
  await page.getByRole("button", { name: "Confirm archive" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Drill archived." }),
  ).toBeVisible();
  await expect(page.getByText("Archived", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "New version" })).toHaveCount(
    0,
  );

  await page.getByRole("link", { name: "Courses", exact: true }).click();
  await page.getByRole("link", { name: "Practice", exact: true }).click();
  await page
    .getByRole("button", { name: `${name} Putting · Archived` })
    .click();
  await expect(page.getByText("23 or fewer", { exact: true })).toBeVisible();
  await page.getByText("Version history", { exact: true }).click();
  await page.getByText("Version 1", { exact: true }).click();
  await expect(page.getByText("7 of 10", { exact: true })).toBeVisible();
});
