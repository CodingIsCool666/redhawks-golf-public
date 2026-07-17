import { expect, test } from "@playwright/test";

test("player can open the featured scorecard and return to round history", async ({
  page,
  isMobile,
}) => {
  await page.goto("/preview");
  await expect(
    page.getByRole("heading", { name: "My practice" }),
  ).toBeVisible();
  const skipLink = page.getByRole("link", { name: "Skip to content" });
  if (isMobile) {
    await skipLink.focus();
  } else {
    await page.keyboard.press("Tab");
  }
  await expect(skipLink).toBeFocused();
  await skipLink.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  await page.getByRole("link", { name: "View scorecard" }).click();
  const scorecard = page.getByRole("table", { name: "Strokes by hole" });
  await expect(
    scorecard.getByRole("row", { name: "Total 36 42 +6" }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Practice rounds", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Practice rounds" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Sign in", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
});

test("coach preview links the roster and player practice history", async ({
  page,
}) => {
  await page.goto("/preview");
  await page
    .getByRole("link", { name: "Coach view in the sample workspace" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Team overview" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "View roster" }).click();
  await expect(page.getByRole("heading", { name: "Players" })).toBeVisible();
  await page.getByRole("link", { name: /Morgan Ellis/ }).click();
  await expect(
    page.getByText("No sample practice rounds for this player."),
  ).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "Players" }).click();
  await page.getByRole("link", { name: /Avery Brooks/ }).click();
  await expect(
    page.getByRole("heading", { name: "Avery Brooks" }),
  ).toBeVisible();
  await page.getByRole("link", { name: /Cedar Bluff/ }).click();
  await expect(
    page.getByRole("table", { name: "Strokes by hole" }),
  ).toBeVisible();
});

test("layouts fit a narrow phone and handle missing routes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  for (const path of [
    "/preview/player/home",
    "/preview/coach/overview",
    "/preview/player/rounds/cedar-bluff-9",
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const signIn = page.getByRole("link", { name: "Sign in", exact: true });
    await expect(signIn).toBeVisible();
    expect(
      await signIn.evaluate((link) => {
        const target = link.getBoundingClientRect();
        return (
          target.width >= 44 &&
          target.height >= 44 &&
          target.left >= 0 &&
          target.right <= window.innerWidth
        );
      }),
    ).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
  await page.goto("/preview/coach/players/unknown");
  await expect(
    page.getByRole("heading", { name: "Player unavailable" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Back to players" }).click();
  await expect(page.getByRole("heading", { name: "Players" })).toBeVisible();
});

test("the offline shell precaches only same-origin static assets", async ({
  page,
  context,
}) => {
  await page.goto("/preview/player/rounds/cedar-bluff-9");
  await expect(
    page.getByRole("table", { name: "Strokes by hole" }),
  ).toBeVisible();
  await page.waitForFunction(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    return registration?.active?.state === "activated";
  });
  await page.reload();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));

  const cachedPaths = await page.evaluate(async () => {
    const names = await caches.keys();
    const requests = await Promise.all(
      names.map(async (name) => (await caches.open(name)).keys()),
    );
    return requests.flat().map(({ url }) => {
      const resource = new URL(url);
      return resource.origin === location.origin ? resource.pathname : url;
    });
  });
  expect(cachedPaths).toContain("/index.html");
  expect(
    cachedPaths.every((path) =>
      /^\/(?:assets\/|icons\/|index\.html$|manifest\.webmanifest$)/.test(path),
    ),
  ).toBe(true);
  const practicePhotos = cachedPaths.filter((path) =>
    /^\/assets\/(?:practice-green|putting)-[\w-]+\.webp$/.test(path),
  );
  expect(practicePhotos).toHaveLength(2);

  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole("table", { name: "Strokes by hole" }),
  ).toBeVisible();
  const photoTypes = await page.evaluate(
    (paths) =>
      Promise.all(
        paths.map(async (path) => {
          const response = await fetch(path);
          return response.ok ? response.headers.get("content-type") : null;
        }),
      ),
    practicePhotos,
  );
  expect(photoTypes).toEqual(["image/webp", "image/webp"]);
  await expect(page.goto("/assets/missing-offline-check.js")).rejects.toThrow();
});
