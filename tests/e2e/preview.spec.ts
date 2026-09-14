import { expect, test } from "@playwright/test";

test.describe("first-route downloads", () => {
  test.use({ serviceWorkers: "block" });

  test("the sample and Sign in load with the team bundle unavailable", async ({
    page,
  }) => {
    const authBundle = /\/assets\/firebaseAuthClient-[\w-]+\.js$/;
    const teamBundle = /\/assets\/firebaseClient-[\w-]+\.js$/;
    const downloads: string[] = [];
    page.on("request", (request) => {
      const { pathname } = new URL(request.url());
      if (authBundle.test(pathname) || teamBundle.test(pathname))
        downloads.push(pathname);
    });
    await page.route(authBundle, (route) => route.abort());
    await page.route(teamBundle, (route) => route.abort());

    await page.goto("/preview");
    await expect(page.getByRole("heading", { name: "My team" })).toBeVisible();
    await page.getByRole("link", { name: "Open practice" }).click();
    await page
      .getByRole("link", { name: "Drill library", exact: true })
      .click();
    await expect(page.getByLabel("Search drills")).toBeVisible();
    await page.getByRole("link", { name: "Stats", exact: true }).click();
    await expect(page.getByLabel("Scoring summary")).toBeVisible();
    await page.getByRole("link", { name: "Team", exact: true }).click();
    await expect(
      page.getByRole("table", { name: "Current published team standings" }),
    ).toBeVisible();
    expect(downloads).toEqual([]);

    await page.unroute(authBundle);
    await page.getByRole("link", { name: "Sign in", exact: true }).click();
    await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
    expect(downloads).toEqual([expect.stringMatching(authBundle)]);
  });
});

test("sample player can follow a skill from Stats to Practice and inspect separate team standings", async ({
  page,
}) => {
  await page.goto("/preview/player/home");
  const navigation = page.getByRole("navigation", {
    name: "Player navigation",
  });
  await expect(navigation.getByRole("link")).toHaveText([
    "Home",
    "Practice",
    "Rounds",
    "Stats",
    "Team",
  ]);
  await navigation.getByRole("link", { name: "Stats" }).click();
  await expect(page.getByLabel("Scoring summary")).toContainText("43.0");
  await expect(page.getByText("3 of 6 chances")).toBeVisible();
  await expect(page.getByText("16.0 ft", { exact: true })).toBeVisible();
  await expect(page.getByText("5 recorded shots")).toBeVisible();
  await expect(page.getByText("4 of 7 chances")).toBeVisible();
  await page.getByRole("link", { name: "Short game drills" }).click();
  await expect(page.getByLabel("Search drills")).toHaveValue("Short game");
  await page.goBack();
  await page.getByRole("button", { name: "18 holes" }).click();
  await expect(page.getByLabel("Scoring summary")).toContainText("82.0");
  await expect(
    page.getByText("Add short-game stats on a scorecard to see them here."),
  ).toBeVisible();
  await page.getByRole("link", { name: "Approach drills" }).click();
  await expect(page.getByLabel("Search drills")).toHaveValue("Approach");
  await page.goBack();
  await expect(page.getByRole("button", { name: "18 holes" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await navigation.getByRole("link", { name: "Team" }).click();
  const table = page.getByRole("table", {
    name: "Current published team standings",
  });
  await expect(
    table.getByRole("row", { name: "2 Avery Brooks You 79.5 6" }),
  ).toBeVisible();
  await expect(
    table.getByRole("row", { name: /Morgan Ellis Provisional/ }),
  ).toBeVisible();
  await page.getByText("Ranking rules").click();
  await expect(
    page.getByText(/18-hole tournament and qualifier results/),
  ).toBeVisible();
  await page.setViewportSize({ width: 320, height: 690 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "125%";
  });
  const current = table.getByRole("row", { name: "2 Avery Brooks You 79.5 6" });
  await expect(current.getByRole("rowheader")).toBeVisible();
  await expect(current.getByText("Rounds used")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});

test("player can open the featured scorecard and return to round history", async ({
  page,
  isMobile,
}) => {
  await page.goto("/preview");
  await expect(page.getByRole("heading", { name: "My team" })).toBeVisible();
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
  await expect(page.getByLabel("Recorded short-game stats")).toContainText(
    "14.0 ft",
  );
  const original = page.viewportSize();
  await page.setViewportSize({ width: 206, height: 830 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "125%";
  });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(206);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "";
  });
  if (original) await page.setViewportSize(original);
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

test("the landscape sample keeps sign-in and navigation reachable with larger text", async ({
  page,
}) => {
  await page.setViewportSize({ width: 821, height: 390 });
  await page.goto("/preview/player/practice");
  await expect(
    page.getByRole("heading", { name: "Practice", exact: true }),
  ).toBeVisible();
  await page.evaluate(async () => {
    document.documentElement.style.fontSize = "125%";
    await document.fonts.ready;
  });
  const header = page.getByRole("banner");
  const signIn = header.getByRole("link", { name: "Sign in" });
  await expect(signIn).toBeInViewport({ ratio: 1 });
  await expect(
    header.getByRole("link", { name: "Home", exact: true }),
  ).toBeInViewport({ ratio: 1 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(821);
  await signIn.click();
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
});

test("the sample connects coach assignments, drill search, and saved sessions", async ({
  page,
}) => {
  await page.goto("/preview/player/home");
  await page.getByRole("link", { name: "Open practice" }).click();
  const tabs = page.getByRole("navigation", { name: "Practice views" });
  await expect(tabs.getByRole("link", { name: "Assignments" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page
    .getByRole("link", { name: /Up-and-down test About 20 min per session/ })
    .click();
  await expect(page.getByText("2 of 3", { exact: true })).toBeVisible();
  await expect(page.getByText("20 min", { exact: true })).toBeVisible();
  await expect(page.getByText("24 strokes or fewer")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Instructions and scoring" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Log session" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("link", { name: "Sign in to log a session" }),
  ).toHaveAttribute("href", "/login");

  await page.getByRole("link", { name: "Assignments", exact: true }).click();
  const skills = page.getByRole("region", { name: "Browse by skill" });
  await expect(skills.getByRole("link", { name: /1 drill$/ })).toHaveCount(2);
  await skills.getByRole("link", { name: "Putting 2 drills" }).click();
  const search = page.getByLabel("Search drills");
  await expect(search).toHaveValue("Putting");
  await expect(page.getByRole("status")).toHaveText("2 matching drills");
  await expect(
    page.getByRole("link", { name: "Driving corridor" }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Lag putting ladder" }).click();
  await page.getByRole("link", { name: "Drill library", exact: true }).click();
  await expect(search).toHaveValue("Putting");
  await search.fill("Putting circle");
  await expect(page.getByRole("status")).toHaveText("1 matching drill");
  await page.getByRole("link", { name: "Three-foot putting circle" }).click();
  await expect(page.getByText("18 of 20", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Drill library", exact: true }).click();
  await expect(search).toHaveValue("Putting circle");
  await search.fill("No such drill");
  await expect(page.getByRole("status")).toHaveText(
    "No drills match your search.",
  );
  await tabs.getByRole("link", { name: "Assignments" }).click();
  await skills.getByRole("link", { name: "All drills" }).click();
  await expect(search).toHaveValue("");
  await tabs.getByRole("link", { name: "Assignments" }).click();
  await skills.getByRole("link", { name: "Short game 2 drills" }).click();
  await expect(search).toHaveValue("Short game");
  await page
    .getByRole("link", { name: "Up-and-down test", exact: true })
    .click();
  await expect(
    page.getByRole("link", { name: "Sign in for voluntary practice" }),
  ).toHaveAttribute("href", "/login");
  await page.getByRole("link", { name: "Open assignment" }).click();
  await expect(page.getByText("2 of 3", { exact: true })).toBeVisible();
  await page.goBack();
  await page.getByRole("link", { name: "Drill library", exact: true }).click();
  await expect(search).toHaveValue("Short game");
  await page.getByRole("button", { name: "Clear drill search" }).click();
  await expect(search).toBeFocused();
  await expect(
    page.getByRole("link", { name: "Driving corridor" }),
  ).toBeVisible();

  await tabs.getByRole("link", { name: "Sessions" }).click();
  await page.getByRole("link", { name: /23 strokes/ }).click();
  await expect(page.getByText("Target met")).toBeVisible();
  await page.getByRole("link", { name: "View assignment" }).click();
  await expect(
    page.getByRole("heading", { name: "Up-and-down test" }),
  ).toBeVisible();

  await page.goto("/preview/player/practice/library/unknown");
  await expect(
    page.getByRole("heading", { name: "Drill unavailable" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Back to drill library" }).click();
  await expect(search).toBeVisible();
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
    "/preview/player/stats",
    "/preview/player/team",
    "/preview/player/practice",
    "/preview/player/practice/library",
    "/preview/player/practice/assignments/sample-up-and-down",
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
    /^\/assets\/(?:practice-drive|practice-green|putting|short-game|driving|approach|course-management|other)-[\w-]+\.webp$/.test(
      path,
    ),
  );
  expect(practicePhotos).toHaveLength(8);
  expect(cachedPaths.filter((path) => path.endsWith(".woff2"))).toHaveLength(1);

  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole("table", { name: "Strokes by hole" }),
  ).toBeVisible();
  expect(
    await page.evaluate(async () => {
      const fonts = await document.fonts.load('700 16px "DM Sans"');
      return fonts[0]?.status;
    }),
  ).toBe("loaded");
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
  expect(photoTypes).toEqual(practicePhotos.map(() => "image/webp"));
  await page.goto("/preview/player/team");
  await expect(
    page.getByRole("table", { name: "Current published team standings" }),
  ).toBeVisible();
  await page.goto("/preview/player/stats");
  await expect(
    page.getByRole("application", { name: "Strokes by round" }),
  ).toBeVisible();
  await page.goto("/preview/player/practice");
  await page.getByRole("link", { name: "Tour stats" }).click();
  await expect(
    page.getByRole("row", { name: "8 ft 52.2% 47.8%" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Approach", exact: true }).click();
  await page.reload();
  await expect(
    page.getByRole("row", { name: "90–100 yd 18.8 ft 33.9 ft" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Approach drills" }).click();
  await expect(page.getByLabel("Search drills")).toHaveValue("Approach");
  await page.getByRole("link", { name: "Assignments", exact: true }).click();
  await page.getByRole("link", { name: "Putting 2 drills" }).click();
  await page.getByRole("link", { name: "Three-foot putting circle" }).click();
  await expect(
    page.getByRole("heading", { name: "Three-foot putting circle" }),
  ).toBeVisible();
  await expect(page.goto("/assets/missing-offline-check.js")).rejects.toThrow();
});
