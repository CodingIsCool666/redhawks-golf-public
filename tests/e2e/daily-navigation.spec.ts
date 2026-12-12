import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, role: "player" | "coach") {
  const password = process.env.REDHAWKS_E2E_PASSWORD;
  if (!password) throw new Error("Missing emulator credentials.");
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(role + "@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/" + role + "/**");
}

test("a password can be checked without submitting and is masked again", async ({
  page,
}) => {
  await page.goto("/login");
  const input = page.getByLabel("Password", { exact: true });
  await input.fill("example-only");
  await expect(input).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(input).toHaveAttribute("type", "text");
  await expect(input).toHaveValue("example-only");
  await page.getByRole("button", { name: "Hide password" }).press("Enter");
  await expect(input).toHaveAttribute("type", "password");
  await expect(page).toHaveURL("/login");
});

test("home shortcuts, nested active tabs and reselecting a long filtered list", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 620 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signIn(page, "player");
  const tabs = page.getByRole("navigation", { name: "Player workspace" });
  const home = tabs.getByRole("link", { name: "Home" });
  await page.getByRole("link", { name: "Schedule", exact: true }).click();
  await expect(page).toHaveURL("/player/schedule");
  await expect(home).toHaveAttribute("aria-current", "page");
  await home.click();
  await page.getByRole("link", { name: "Swing review" }).click();
  await expect(
    page.getByRole("button", { name: "Choose a swing" }),
  ).toBeVisible();
  await expect(tabs.getByRole("link", { name: "Practice" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const rounds = tabs.getByRole("link", { name: "Rounds" });
  await rounds.click();
  await page.getByRole("button", { name: /Filter rounds/ }).click();
  const type = page.getByRole("combobox", { name: "Round type" });
  await type.selectOption("practice");
  await expect(
    page
      .getByRole("region", { name: "Saved rounds" })
      .getByRole("link")
      .first(),
  ).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(0);
  const prior = page.url();
  await rounds.click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page).toHaveURL(prior);
  await expect(type).toHaveValue("practice");
  await expect(page.getByRole("main")).toBeFocused();
});

test("coach tools fit a single thumb-accessible row on small screens", async ({
  page,
}) => {
  await signIn(page, "coach");
  const tabs = page.getByRole("navigation", { name: "Coach workspace" });
  const links = tabs.getByRole("link");
  await expect(links).toHaveCount(5);
  for (const width of [320, 375, 402, 768]) {
    await page.setViewportSize({ width, height: 760 });
    const boxes = await links.evaluateAll((nodes) =>
      nodes.map((n) => {
        const { left, top, width, height, right, bottom } =
          n.getBoundingClientRect();
        const label = n.querySelector("span:not(.full-tab-label)");
        const range = document.createRange();
        if (label) range.selectNodeContents(label);
        return {
          left,
          top,
          width,
          height,
          right,
          bottom,
          labelLines: range.getClientRects().length,
        };
      }),
    );
    for (const box of boxes) {
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(width);
      expect(box.top).toBe(boxes[0]?.top);
      expect(box.bottom).toBeLessThanOrEqual(760);
      expect(box.top).toBeGreaterThan(620);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.labelLines).toBe(1);
    }
  }
  await tabs.getByRole("link", { name: "Practice" }).click();
  await expect(
    page.getByRole("heading", { name: "Drill library" }),
  ).toBeVisible();
  await tabs.getByRole("link", { name: "Team access" }).click();
  await expect(
    page.getByRole("button", { name: "Invite players" }),
  ).toBeVisible();
  await tabs.getByRole("link", { name: "Courses" }).click();
  await expect(
    page.getByRole("heading", { name: "Course library" }),
  ).toBeVisible();
});
