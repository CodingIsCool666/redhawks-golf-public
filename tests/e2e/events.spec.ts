import { writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("a coach schedules and manages distinct rounds on the same day", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const password = process.env.REDHAWKS_E2E_PASSWORD;
  if (!password)
    throw new Error("The emulator fixture password was not initialized.");
  const webkit = testInfo.project.name === "webkit";
  const course = webkit ? "Cypress Glen" : "Cedar Creek";
  const event = webkit ? "Autumn Invitational" : "Fall Invitational";
  const playedDate = webkit ? "2026-11-28" : "2026-11-29";
  const playedDateLabel = webkit ? "Nov 28, 2026" : "Nov 29, 2026";

  await page.goto("/coach/events/new");
  await page.getByLabel("Email", { exact: true }).fill("coach@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "New event" })).toBeVisible();
  await page.getByLabel("Event name").fill(event);
  await page.getByLabel("Event type").selectOption("tournament");
  await page.getByRole("button", { name: "Create event" }).click();
  await expect(page.getByRole("heading", { name: event })).toBeVisible();

  await page.getByRole("link", { name: "Courses", exact: true }).click();
  await page.getByRole("button", { name: "New course" }).click();
  await page.getByLabel("Course name").fill(course);
  await page.getByRole("button", { name: "Save course" }).click();
  await expect(page.getByRole("heading", { name: course })).toBeVisible();
  await page.getByRole("button", { name: "Add tee" }).click();
  await page.getByLabel("Tee label").fill("Blue tees");
  await page
    .getByRole("group", { name: "Full 18" })
    .getByLabel("Pars in hole order")
    .fill("4 5 3 4 4 5 3 4 4 4 5 3 4 4 5 3 4 4");
  await page.getByRole("combobox", { name: "Segment" }).selectOption("back9");
  await page.getByRole("button", { name: "Add segment" }).click();
  await page.getByRole("button", { name: "Save tee" }).click();
  await expect(page.getByRole("heading", { name: "Blue tees" })).toBeVisible();

  await page.getByRole("link", { name: "Events", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Events" })).toBeVisible();
  await page.getByRole("link", { name: new RegExp(event) }).click();
  await expect(
    page.getByRole("heading", { name: "No rounds scheduled" }),
  ).toBeVisible();

  for (const [index, segment] of ["Full 18", "Back nine"].entries()) {
    await page.getByRole("button", { name: "Add round", exact: true }).click();
    await expect(page.getByLabel("Round number")).toHaveValue(
      String(index + 1),
    );
    await page.getByLabel("Round date").fill("2026-11-30");
    await page
      .getByRole("combobox", { name: "Course", exact: true })
      .selectOption({ label: course });
    await page
      .getByRole("combobox", { name: "Tee", exact: true })
      .selectOption({ label: "Blue tees" });
    await page
      .getByRole("combobox", { name: "Holes", exact: true })
      .selectOption({ label: segment });
    if (index === 0)
      await page.screenshot({
        path: testInfo.outputPath("event-round-form.png"),
        fullPage: true,
      });
    await page.getByRole("button", { name: "Save round" }).click();
    await expect(page.getByText(/^Round saved\./)).toBeVisible();
    const savedRound = page.getByRole("article", {
      name: `Round ${index + 1}`,
    });
    await expect(savedRound.getByText(segment, { exact: false })).toBeVisible({
      timeout: 20_000,
    });
  }
  const roundOne = page.getByRole("article", { name: "Round 1" });
  const roundTwo = page.getByRole("article", { name: "Round 2" });
  for (const round of [roundOne, roundTwo]) {
    await expect(round.getByText("Nov 30, 2026")).toBeVisible();
    await expect(round.getByText(course, { exact: true })).toBeVisible();
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("coach-event.png"),
    fullPage: true,
  });

  await roundOne.getByText("Manage round", { exact: true }).click();
  await roundOne.getByRole("button", { name: "Edit round" }).click();
  await expect(
    page.getByRole("button", { name: "Change course or tee" }),
  ).toBeVisible();
  await page.getByLabel("Round date").fill(playedDate);
  await page.getByRole("button", { name: "Save round" }).click();
  await expect(roundOne.getByText(playedDateLabel)).toBeVisible();
  await expect(roundOne.getByText("Blue tees · Full 18")).toBeVisible();

  await roundTwo.getByText("Manage round", { exact: true }).click();
  await roundTwo.getByRole("button", { name: "Cancel round" }).click();
  await roundTwo.getByRole("button", { name: "Confirm cancellation" }).click();
  await expect(roundTwo.getByText("Cancelled", { exact: true })).toBeVisible();
  await roundTwo.getByRole("button", { name: "Reopen round" }).click();
  await expect(roundTwo.getByText("Open", { exact: true })).toBeVisible();

  const renamed = event + " Golf";
  await page.getByRole("button", { name: "Edit event name" }).click();
  await page.getByRole("textbox", { name: "Event name" }).fill(renamed);
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(
    page.getByRole("heading", { name: renamed, exact: true }),
  ).toBeVisible();
  await page.clock.setFixedTime(new Date("2026-11-30T18:00:00Z"));
  await page.getByRole("link", { name: "Performance", exact: true }).click();
  const nextOnCoachHome = page.getByRole("region", { name: "Next round" });
  const upcomingCoachRound = nextOnCoachHome.getByRole("link", {
    name: new RegExp(renamed),
  });
  await expect(upcomingCoachRound).toContainText("Round 2 · 9 holes");
  await expect(upcomingCoachRound.locator("time")).toHaveAttribute(
    "datetime",
    "2026-11-30",
  );
  await upcomingCoachRound.click();
  await expect(
    page.getByRole("heading", { name: "Round 2 entries" }),
  ).toBeVisible();
  await page.getByRole("link", { name: renamed, exact: true }).click();
  await page.getByRole("button", { name: "Close event" }).click();
  const confirm = page.getByRole("button", { name: "Confirm close" });
  await confirm.click();
  await expect(confirm).toBeVisible();
  await page
    .getByRole("checkbox", {
      name: "I’ve reviewed any outstanding entries and scores.",
    })
    .check();
  await confirm.click();
  await expect(
    page.getByRole("button", { name: "Add round", exact: true }),
  ).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Closed", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Reopen event" }).click();
  await expect(
    page.getByRole("button", { name: "Add round", exact: true }),
  ).toBeEnabled();

  await roundOne.getByRole("link", { name: "Round 1 entries" }).click();
  await expect(
    page.getByRole("heading", { name: "Round 1 entries" }),
  ).toBeVisible();
  const coachEntriesPath = new URL(page.url()).pathname;
  const review = page.getByRole("button", { name: "Review & lock" });
  await expect(review).toBeDisabled();
  await page.getByRole("checkbox", { name: /Sample Player/ }).check();
  await page.getByRole("button", { name: "Post lineup" }).click();
  const lineup = page.locator(".lineup-notice");
  await expect(lineup).toContainText("Sample Player");
  await expect(lineup).not.toContainText("Sample Entrant");
  await page.getByRole("checkbox", { name: /Sample Entrant/ }).check();
  await page.getByRole("button", { name: "Update lineup" }).click();
  await expect(lineup).toContainText("Sample Entrant");
  await expect(page.getByText("2 selected", { exact: true })).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("select-entrants.png"),
    fullPage: true,
  });
  await page.clock.setFixedTime(new Date(playedDate + "T18:00:00Z"));
  await page.getByRole("link", { name: "Performance", exact: true }).click();
  await expect(nextOnCoachHome).toContainText("Sample Entrant");
  await nextOnCoachHome
    .getByRole("link", { name: "Schedule", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Tournament schedule" }),
  ).toBeVisible();
  const postedRound = page
    .getByRole("listitem")
    .filter({ hasText: renamed })
    .filter({ hasText: "Sample Entrant" });
  await expect(postedRound).toContainText("Sample Player");
  await expect(
    page.getByRole("button", { name: "My tournaments" }),
  ).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("coach-schedule.png"),
    fullPage: true,
  });
  await postedRound.getByRole("link", { name: /Manage lineup/ }).click();
  await expect(page.getByText("2 selected", { exact: true })).toBeVisible();
  await page.clock.setFixedTime(new Date("2026-11-30T18:00:00Z"));
  const slotSetupStartedAt = performance.now();
  await review.click();
  await expect(
    page.getByRole("heading", { name: "Confirm entrants and lock setup" }),
  ).toBeFocused();
  const confirmEntrants = page.getByRole("button", {
    name: "Confirm and lock",
  });
  if (webkit) {
    await confirmEntrants.click();
  } else {
    const appOrigin = new URL(page.url()).origin;
    const readPath = (url: URL) => url.pathname.endsWith("/documents:batchGet");
    let lockAcknowledged = false;
    await page.route(readPath, (route) =>
      lockAcknowledged
        ? route.fulfill({
            status: 400,
            headers: { "access-control-allow-origin": appOrigin },
            json: {
              error: {
                code: 400,
                status: "INVALID_ARGUMENT",
                message: "Fixture saved setup read failure",
              },
            },
          })
        : route.continue(),
    );
    try {
      const locked = page.waitForResponse((response) => {
        lockAcknowledged =
          response.ok() && new URL(response.url()).pathname.endsWith(":commit");
        return lockAcknowledged;
      });
      await confirmEntrants.click();
      await locked;
      await expect(page.getByRole("alert")).toContainText(
        "Entrants confirmed. The saved setup couldn’t be loaded.",
      );
      await expect(confirmEntrants).toHaveCount(0);
    } finally {
      await page.unroute(readPath);
    }
    await page.getByRole("button", { name: "Try again" }).click();
  }
  await expect(page.getByText("Setup locked", { exact: true })).toBeVisible();
  const slots = page.getByRole("list", { name: "Entrant score slots" });
  await expect(slots.getByText("Slot missing", { exact: true })).toHaveCount(2);
  await page.getByRole("button", { name: "Create missing slots" }).click();
  await expect(slots.getByText("Result pending", { exact: true })).toHaveCount(
    2,
  );
  await expect(slots.getByText("Slot missing", { exact: true })).toHaveCount(0);
  const slotSetupMs = Math.round(performance.now() - slotSetupStartedAt);
  await page.reload();
  await expect(slots.getByRole("listitem")).toHaveCount(2);
  await expect(slots.getByText("Result pending", { exact: true })).toHaveCount(
    2,
  );
  await expect(
    page.getByRole("button", { name: "Create missing slots" }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("official-slots.png"),
    fullPage: true,
  });
  await page.getByRole("link", { name: renamed, exact: true }).click();
  await roundOne.getByText("Manage round", { exact: true }).click();
  await expect(
    roundOne.getByRole("button", { name: "Edit round" }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.clock.setFixedTime(new Date(playedDate + "T18:00:00Z"));
  await page.goto("/player/home");
  await page.getByLabel("Email", { exact: true }).fill("player@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  const nextRound = page.getByRole("region", { name: "Next assigned round" });
  const upcoming = nextRound.getByRole("link", { name: new RegExp(renamed) });
  await expect(upcoming).toBeVisible();
  await expect(upcoming).toContainText("Today");
  await expect(upcoming).toContainText(course);
  await expect(upcoming.locator("time")).toHaveAttribute(
    "datetime",
    playedDate,
  );
  const upcomingPath = await upcoming.getAttribute("href");
  await expect(nextRound).toContainText("Sample Entrant");
  await page.getByRole("link", { name: "Schedule", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Tournament schedule" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "My tournaments" }).click();
  const myTournament = page
    .getByRole("listitem")
    .filter({ hasText: renamed })
    .filter({ hasText: "Sample Entrant" })
    .first();
  await expect(myTournament).toContainText("Sample Player (you)");
  await expect(myTournament).toContainText("Playing");
  await page.screenshot({
    path: testInfo.outputPath("player-schedule.png"),
    fullPage: true,
  });
  await page.getByRole("link", { name: "Back home" }).click();
  await expect(upcoming).toBeVisible();
  const practice = page.getByRole("region", { name: "Recent practice scores" });
  await expect(practice.getByRole("listitem")).toHaveCount(3);
  await expect(practice.getByText(/9 holes/).first()).toBeVisible();
  await expect(practice.getByText(/18 holes/).first()).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("player-home-next-round.png"),
    fullPage: true,
  });
  await page.clock.setFixedTime(new Date("2026-12-01T18:00:00Z"));
  await nextRound.getByRole("link", { name: "All rounds" }).click();
  const assigned = page.getByRole("region", { name: "Assigned rounds" });
  const own = assigned.getByRole("link", { name: new RegExp(course) });
  await expect(own).toHaveCount(1);
  await expect(own).toContainText("Awaiting coach result");
  await expect(own).not.toHaveAccessibleName(/strokes/);
  expect(upcomingPath).not.toBeNull();
  expect(await own.getAttribute("href")).toBe(upcomingPath);
  const filterRounds = page.getByRole("button", { name: /Filter rounds/ });
  await filterRounds.click();
  const roundType = page.getByRole("combobox", { name: "Round type" });
  await roundType.selectOption("practice");
  await expect(assigned).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Saved rounds" }),
  ).toBeVisible();
  await roundType.selectOption("qualifier");
  await expect(page.getByRole("region", { name: "Saved rounds" })).toHaveCount(
    0,
  );
  await expect(assigned).toBeVisible();
  await expect(assigned.getByText(/Loading assigned rounds/)).toHaveCount(0);
  await expect(assigned.getByRole("alert")).toHaveCount(0);
  await expect(own).toHaveCount(0);
  await roundType.selectOption("tournament");
  await expect(own).toBeVisible();
  await expect(own).toHaveAttribute("href", upcomingPath + "?type=tournament");
  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect.poll(() => own.getAttribute("href")).toBe(upcomingPath);
  await own.click();
  const result = page.getByRole("region", { name: "Official result" });
  await expect(result.getByText("Awaiting coach result")).toBeVisible();
  await expect(page.getByRole("heading", { name: renamed })).toBeVisible();
  const playerRoundPath = new URL(page.url()).pathname;
  await page.getByRole("button", { name: "Log my scorecard" }).click();
  await page.getByRole("spinbutton", { name: "Total strokes" }).fill("81");
  await expect(page.getByText("Draft saved on this device")).toBeVisible();
  await page.getByRole("button", { name: "Review round" }).click();
  await page.context().setOffline(true);
  try {
    await page.getByRole("button", { name: "Save my scorecard" }).click();
    await expect(
      page.getByText("Saved on this device. Waiting to sync."),
    ).toBeVisible();
    await expect(page.getByText("Scorecard saved to the team")).toHaveCount(0);
  } finally {
    await page.context().setOffline(false);
  }
  await expect(page.getByText("Scorecard saved to the team")).toBeVisible({
    timeout: 15_000,
  });
  await expect(result.getByText("Awaiting coach result")).toBeVisible();
  await expect(page.getByText("81", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Scorecard saved to the team")).toBeVisible({
    timeout: 15_000,
  });
  await expect(result.getByText("Awaiting coach result")).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("player-official-scorecard.png"),
    fullPage: true,
  });

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.goto("/coach/overview");
  await page.getByLabel("Email", { exact: true }).fill("coach@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  const coachResults = page.getByRole("region", { name: "Results to confirm" });
  const pendingLink = coachResults.getByRole("link", {
    name: new RegExp(renamed),
  });
  await expect(pendingLink).toHaveAttribute("href", coachEntriesPath);
  await expect(pendingLink).toContainText("2 pending");
  await page.getByRole("button", { name: "9 holes", exact: true }).click();
  await expect(
    coachResults.getByText("No results to confirm in this view."),
  ).toBeVisible();
  await page.getByRole("button", { name: "18 holes", exact: true }).click();
  await expect(pendingLink).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("results-to-confirm.png"),
    fullPage: true,
  });
  await pendingLink.click();
  await page.getByRole("button", { name: "Enter results" }).click();
  await page
    .getByRole("combobox", { name: "Outcome for Sample Player" })
    .selectOption("completed");
  const gross = page.getByRole("spinbutton", {
    name: "Gross strokes for Sample Player",
  });
  await expect(gross).toHaveValue("");
  await expect(page.getByText("Player scorecard 81")).toBeVisible();
  const reviewResults = page.getByRole("button", {
    name: "Review results",
    exact: true,
  });
  await reviewResults.click();
  await expect(
    page.getByText("Enter a whole score from 1 to 500."),
  ).toBeVisible();
  const entryStartedAt = performance.now();
  await gross.fill("79");
  await page
    .getByRole("combobox", { name: "Outcome for Sample Entrant" })
    .selectOption("dns");
  await expect(
    page.getByRole("spinbutton", { name: "Gross strokes for Sample Entrant" }),
  ).toBeDisabled();
  const entryMs = performance.now() - entryStartedAt;
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("coach-results-grid.png"),
    fullPage: true,
  });
  const reviewStartedAt = performance.now();
  await reviewResults.click();
  const resultReview = page.getByRole("list", { name: "Results to confirm" });
  await expect(resultReview.getByText("79 strokes")).toBeVisible();
  await expect(resultReview.getByText("Did not start")).toBeVisible();
  await page.getByRole("button", { name: "Confirm 2 results" }).click();
  await expect(slots.getByText("Score confirmed · 79")).toBeVisible({
    timeout: 15_000,
  });
  await expect(slots.getByText("Did not start")).toBeVisible();
  await expect(slots.getByText("Result pending")).toHaveCount(0);
  const entryAndConfirmationMs = Math.round(
    entryMs + performance.now() - reviewStartedAt,
  );
  await page.getByRole("link", { name: "Performance", exact: true }).click();
  await expect(
    coachResults.getByText("No results to confirm in this view."),
  ).toBeVisible();
  await page.goBack();
  await page.reload();
  await expect(slots.getByRole("listitem")).toHaveCount(2);
  await expect(slots.getByText("Score confirmed · 79")).toHaveCount(1);
  await expect(slots.getByText("Did not start")).toHaveCount(1);
  await writeFile(
    testInfo.outputPath("result-entry-timing.json"),
    JSON.stringify({
      browser: testInfo.project.name,
      entrants: 2,
      slotSetupMs,
      entryAndConfirmationMs,
    }),
  );

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.goto(playerRoundPath);
  await page.getByLabel("Email", { exact: true }).fill("player@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(result.getByText("79", { exact: true })).toBeVisible();
  await expect(result.getByText("Coach confirmed")).toBeVisible();
  await expect(page.getByText("81", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Your scorecard and the coach-confirmed total differ."),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("player-confirmed-result.png"),
    fullPage: true,
  });
  await page
    .getByRole("main")
    .getByRole("link", { name: "Rounds", exact: true })
    .click();
  await expect(own).toHaveAccessibleName(
    /Coach confirmed.*79 strokes.*\+7 to par/,
  );
  await page.getByRole("link", { name: "Stats", exact: true }).click();
  const typeFilter = page.getByRole("combobox", { name: "Round type" });
  await expect(typeFilter).toHaveValue("tournament");
  const recent = page.getByRole("region", { name: "Recent scores" });
  const scoringRow = recent
    .getByRole("row")
    .filter({ hasText: playedDateLabel });
  await expect(
    scoringRow.getByRole("cell", { name: "79", exact: true }),
  ).toBeVisible();
  await expect(
    scoringRow.getByRole("cell", { name: "81", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText(
      /scorecards? with a different total excluded from game stats/,
    ),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("official-stats.png"),
    fullPage: true,
  });
  await typeFilter.selectOption("qualifier");
  await expect(page.getByText("No 18-hole rounds in this view.")).toBeVisible();
  await typeFilter.selectOption("tournament");
  await page.getByRole("button", { name: "9 holes", exact: true }).click();
  await expect(page.getByText("No 9-hole rounds in this view.")).toBeVisible();

  await page.getByRole("link", { name: "Home", exact: true }).click();
  const homeScoring = page.getByRole("region", { name: "18-hole tournaments" });
  await expect(homeScoring.getByText(/^(79|80)\.0$/)).toBeVisible();
  await expect(homeScoring.getByText(/^[12] confirmed rounds?$/)).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.goto(coachEntriesPath);
  await page.getByLabel("Email", { exact: true }).fill("coach@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page
    .getByRole("button", { name: "Result history for Sample Player" })
    .click();
  await expect(page.getByText("No corrections recorded.")).toBeVisible();
  await page.getByRole("button", { name: "Make correction" }).click();
  await page.getByRole("spinbutton", { name: "Gross strokes" }).fill("81");
  const reason = "Posted total corrected after scorecard review.";
  await page.getByLabel("Reason for correction").fill(reason);
  const saveCorrection = page.getByRole("button", { name: "Save correction" });
  const makeCorrection = page.getByRole("button", { name: "Make correction" });
  const savedNotice = page.getByText(/^Correction saved\./);
  let correctionWrites = 0;
  page.on("request", (request) => {
    if (
      new URL(request.url()).pathname.endsWith("/documents:commit") &&
      request.postData()?.includes("/corrections/") &&
      request.postData()?.includes('"update"')
    )
      correctionWrites++;
  });
  if (webkit) {
    await saveCorrection.click();
  } else {
    const appOrigin = new URL(page.url()).origin;
    const readPath = (url: URL) => url.pathname.endsWith("/documents:batchGet");
    await page.route(readPath, (route) =>
      route.request().postData()?.includes("/corrections/r-2")
        ? route.fulfill({
            status: 400,
            headers: { "access-control-allow-origin": appOrigin },
            json: {
              error: {
                code: 400,
                status: "INVALID_ARGUMENT",
                message: "Fixture saved correction read failure",
              },
            },
          })
        : route.continue(),
    );
    try {
      await saveCorrection.click();
      await expect(savedNotice).toBeVisible();
      await expect(page.getByRole("alert")).toContainText(
        "The updated result and history couldn’t be loaded.",
      );
      await expect(saveCorrection).toHaveCount(0);
      await expect(makeCorrection).toHaveCount(0);
      await expect(page.getByText("79 strokes", { exact: true })).toHaveCount(
        0,
      );
      await expect(page.getByText("No corrections recorded.")).toHaveCount(0);
      await page.screenshot({
        path: testInfo.outputPath("coach-correction-retry.png"),
        fullPage: true,
      });
    } finally {
      await page.unroute(readPath);
    }
    await page.getByRole("button", { name: "Load saved correction" }).click();
  }
  const history = page.getByRole("list", { name: "Recorded corrections" });
  await expect(savedNotice).toHaveText("Correction saved.");
  await expect(makeCorrection).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Sample Player" }),
  ).toBeFocused();
  await expect(history.getByRole("listitem")).toHaveCount(1);
  await expect(history.getByText(reason, { exact: true })).toBeVisible();
  await expect(history.getByText("79 strokes", { exact: true })).toBeVisible();
  await expect(history.getByText("81 strokes", { exact: true })).toBeVisible();
  expect(correctionWrites).toBe(1);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("coach-correction-history.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Score slots", exact: true }).click();
  await expect(slots.getByText("Score confirmed · 81")).toBeVisible();
  await page.getByRole("link", { name: "Performance", exact: true }).click();
  await expect(typeFilter).toHaveValue("tournament");
  await page
    .getByRole("button", { name: "Sample Player", exact: true })
    .click();
  await expect(
    scoringRow.getByRole("cell", { name: "81", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("navigation", { name: "Coach workspace" })
    .getByRole("link", { name: "Events", exact: true })
    .click();
  const scheduledEvent = page.getByRole("link", { name: new RegExp(renamed) });
  await expect(scheduledEvent).toBeVisible();
  await scheduledEvent.click();
  const finalSchedule = page.getByRole("region", { name: "Round schedule" });
  await expect(
    finalSchedule.getByRole("heading", { name: "Round 2" }),
  ).toBeVisible();
  const cancelEvent = page.getByRole("button", {
    name: "Cancel event",
    exact: true,
  });
  await cancelEvent.focus();
  await cancelEvent.press("Enter");
  const confirmCancellation = page.getByRole("button", {
    name: "Confirm cancellation",
  });
  await expect(confirmCancellation).toBeVisible();
  await confirmCancellation.click();
  await expect(page.getByText("Cancelled", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.goto(playerRoundPath);
  await page.getByLabel("Email", { exact: true }).fill("player@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(result.getByText("81", { exact: true })).toBeVisible();
  await expect(page.getByText("Scorecard saved to the team")).toBeVisible();
  await expect(
    page.getByText("Your scorecard and the coach-confirmed total differ."),
  ).toHaveCount(0);
  await expect(
    result.getByText("Cancelled round", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("main")
    .getByRole("link", { name: "Rounds", exact: true })
    .click();
  await page.getByRole("link", { name: "Stats", exact: true }).click();
  await expect(page.getByText(/cancelled rounds? excluded/)).toBeVisible();
  await expect(scoringRow).toHaveCount(0);
});
