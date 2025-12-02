import { expect, test } from "@playwright/test";

test("coach can create, edit, archive and restore course templates", async ({
  page,
}, testInfo) => {
  const password = process.env.REDHAWKS_E2E_PASSWORD;
  if (!password)
    throw new Error("The emulator fixture password was not initialized.");
  const course =
    testInfo.project.name === "webkit" ? "Juniper Ridge" : "Cedar Bluff";

  await page.goto("/coach/courses");
  await page.getByLabel("Email", { exact: true }).fill("coach@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: "Course library" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "New course" }).click();
  await page.getByLabel("Course name").fill(course);
  await page.getByRole("button", { name: "Save course" }).click();
  await expect(page.getByRole("heading", { name: course })).toBeVisible();

  await page.getByRole("button", { name: "Add tee" }).click();
  await page.getByLabel("Tee label").fill("Blue tees");
  await page.getByLabel("Rating category").fill("Sample category");
  const full = page.getByRole("group", { name: "Full 18" });
  await full
    .getByLabel("Pars in hole order")
    .fill("4 5 3 4 4 5 3 4 4 4 5 3 4 4 5 3 4 4");
  await full.getByLabel("Course rating").fill("73.5");
  await full.getByLabel("Slope rating").fill("138");
  await full.getByLabel("Rating source").fill("Fictional scorecard");
  await page.getByRole("combobox", { name: "Segment" }).selectOption("back9");
  await page.getByRole("button", { name: "Add segment" }).click();
  const back = page.getByRole("group", { name: "Back nine" });
  await expect(back.getByLabel("Pars in hole order")).toHaveValue(
    "4 5 3 4 4 5 3 4 4",
  );
  await expect(back.getByLabel("Course rating")).toHaveValue("");
  await expect(page.locator("body")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("tee-editor.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Save tee" }).click();
  await expect(page.getByRole("heading", { name: "Blue tees" })).toBeVisible();

  await page.getByRole("button", { name: "Edit Blue tees" }).click();
  await expect(full.getByLabel("Course rating")).toHaveValue("73.5");
  await expect(back.getByLabel("Course rating")).toHaveValue("");
  await page.getByLabel("Tee label").fill("Tournament tees");
  await page.getByRole("button", { name: "Save tee" }).click();
  await expect(
    page.getByRole("heading", { name: "Tournament tees" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Archive Tournament tees" }).click();
  await expect(
    page.getByRole("button", { name: "Restore Tournament tees" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Restore Tournament tees" }).click();
  await expect(
    page.getByRole("button", { name: "Archive Tournament tees" }),
  ).toBeVisible();

  await page
    .getByRole("button", { name: "Archive course", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Restore course" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Add tee" })).toHaveCount(0);
  await page.getByRole("button", { name: "Restore course" }).click();
  await expect(
    page.getByRole("button", { name: "Archive course", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Tournament tees" }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("course-library.png"),
    fullPage: true,
  });
});
