import { expect, test, type Page } from "@playwright/test";
import { fixtureGolfer } from "../fixtures/golfer";

const preview = "/preview/player/practice/swing";
const unreadable = {
  name: "unreadable.mov",
  mimeType: "video/quicktime",
  buffer: Buffer.from("unsupported file"),
};
// Two seconds of green with a dark vertical shaft and a white ball at 240×320,
// 25 fps. This synthetic FFmpeg clip also exercises the no-motion path.
const fixture = "tests/fixtures/steady.webm";

for (const role of ["coach", "player"]) {
  test(
    role + " can open a private review from Practice after sign-in",
    async ({ page }) => {
      const password = process.env.REDHAWKS_E2E_PASSWORD;
      if (!password) throw new Error("Missing emulator password");
      await page.goto("/" + role + "/practice");
      await page
        .getByLabel("Email", { exact: true })
        .fill(role + "@example.test");
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.getByRole("link", { name: "Swing review" }).click();
      await expect(page).toHaveURL("/" + role + "/practice/swing");
      await expect(
        page.getByRole("button", { name: "Choose a swing" }),
      ).toBeVisible();
      await page
        .locator(".swing-review")
        .getByRole("link", { name: "Practice" })
        .click();
      await expect(page).toHaveURL("/" + role + "/practice");
    },
  );
}

test("explore pro positions, recover from unsupported media and leave cleanly", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 670 });
  await page.goto(preview);
  await page.getByRole("button", { name: "Delivery" }).click();
  await expect(page.getByRole("dialog", { name: "Delivery" })).toBeVisible();
  const enlarged = page.getByRole("dialog").getByRole("img");
  await expect
    .poll(() => enlarged.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  expect((await enlarged.boundingBox())?.width).toBeGreaterThan(240);
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Face-on" }).click();
  await expect(
    page.getByRole("heading", { name: "Suvichaya Vinijchaitham" }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".swing-photos img[alt*='face-on']")).toHaveCount(
    3,
  );
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose a swing" }).click();
  await (await chooser).setFiles(unreadable);
  await expect(page.getByRole("alert")).toContainText("can’t play");
  await expect(page.getByText("unreadable.mov")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Choose another clip" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back to swing review" }).click();
  await expect(page.locator("video")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

async function position(page: Page, ms: number) {
  const slider = page.getByRole("slider", { name: "Clip position" });
  await slider.evaluate((range, value) => {
    if (!(range instanceof HTMLInputElement))
      throw new Error("Missing timeline");
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(range, String(value));
    range.dispatchEvent(new Event("input", { bubbles: true }));
  }, ms);
  await expect(slider).toHaveValue(String(ms));
}

// A synthetic black shaft and head rotate away from address and back over
// two seconds. The fixture contains no audio, player or camera metadata.
test("the clubhead trail follows playback, rewinds and clears with the clip", async ({
  page,
  context,
  browserName,
}) => {
  await page.setViewportSize({ width: 320, height: 670 });
  await page.goto(preview);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const input = page.locator(".swing-review input[type=file]");
  const trail = button("Clubhead trail");
  const path = page.locator(".trail-path");
  await expect(button("Choose a swing")).toBeVisible();
  await context.setOffline(true);
  await input.setInputFiles("tests/fixtures/club-arc.webm");
  if (browserName === "webkit" && process.platform === "win32") {
    const alert = page.getByRole("alert");
    await expect(alert.or(trail)).toBeVisible({ timeout: 15000 });
    if (await alert.isVisible()) {
      await expect(alert).toContainText("can’t play");
      await expect(path).toHaveCount(0);
      return;
    }
  }
  await expect(trail).toHaveAttribute("aria-pressed", "true");
  await button("Play video").click();
  await expect(page.locator("video")).toHaveJSProperty("ended", true);
  await expect(path).toBeVisible();
  const whole = await path.getAttribute("d");
  await position(page, 1000);
  await expect(path).toBeVisible();
  const first = await path.getAttribute("d");
  expect(first?.length).toBeLessThan(whole?.length ?? 0);
  await button("Guides").click();
  await expect(path).toHaveCount(0);
  await button("Finish").click();
  await expect(path).toHaveAttribute("d", first ?? "");
  await trail.click();
  await expect(trail).toHaveAttribute("aria-pressed", "false");
  await expect(path).toHaveCount(0);
  await trail.click();
  await expect(path).toHaveAttribute("d", first ?? "");
  await position(page, 0);
  await expect(path).toHaveCount(0);
  await trail.click();
  await button("Play video").click();
  await expect(page.locator("video")).toHaveJSProperty("ended", true);
  await expect(path).toHaveCount(0);
  await button("Done").click();
  await input.setInputFiles(fixture);
  await expect(trail).toHaveAttribute("aria-pressed", "true");
  await position(page, 1400);
  await expect(path).toHaveCount(0);
  await button("Play video").click();
  await expect(page.getByText(/No clear trail/)).toBeVisible();
  await expect(path).toHaveCount(0);
  await button("Done").click();
});

// A synthetic shaft turns from address to the top at 1.65 s and crosses
// address again at 2 s. No player footage or sound is in this fixture.
test("one analysis finds four editable moments and a trail before manual playback", async ({
  page,
  browserName,
  context,
}) => {
  test.setTimeout(50000);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(preview);
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  await expect(button("Choose a swing")).toBeVisible();
  const input = page.locator(".swing-review input[type=file]");
  const slider = page.getByRole("slider");
  const motion = "tests/fixtures/swing-motion.webm";
  const network: string[] = [];
  await context.setOffline(true);
  page.on("request", (req) => {
    if (req.method() !== "GET" || req.url().includes("swing-motion.webm"))
      network.push(req.method());
  });
  await input.setInputFiles(motion);
  if (browserName === "webkit" && process.platform === "win32") {
    const alert = page.getByRole("alert");
    await expect(alert.or(slider)).toBeVisible({ timeout: 15000 });
    if (await alert.isVisible()) {
      await expect(alert).toContainText("can’t play");
      return;
    }
  }
  await position(page, 420);
  const analyze = button(/^Analyze swing/);
  await analyze.click();
  await button("Clubhead trail").click();
  await expect(button("Clubhead trail")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await button("Clubhead trail").click();
  await button("Back to video").first().click();
  await expect(slider).toHaveValue("420");
  await analyze.click();
  const jumps = page.getByRole("group", { name: "Jump to a checkpoint" });
  await expect(jumps).toBeVisible({ timeout: 10000 });
  await expect(
    page.getByText("Estimated moments", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/Mark 1 of 4/)).toHaveCount(0);
  await expect(page.locator(".trail-path")).toBeVisible();
  expect(
    await page
      .locator(".trail-path")
      .evaluate((path) => parseFloat(getComputedStyle(path).strokeWidth)),
  ).toBeLessThan(2);
  await expect(jumps.locator("button")).toHaveCount(4);
  const before = await jumps.locator("button").allTextContents();
  for (const [key, target] of [
    ["Takeaway", 650],
    ["Top", 1650],
    ["Delivery", 1900],
    ["Impact", 2000],
  ] as const) {
    await button(new RegExp("^" + key + " ")).click();
    expect(Math.abs(Number(await slider.inputValue()) - target)).toBeLessThan(
      160,
    );
  }
  await expect(page.getByRole("table")).toHaveCount(0);
  await button("Confirm & show timing").click();
  await expect(page.getByRole("table")).toContainText("Estimated timing");
  await button("Edit marks").click();
  await button("Impact").click();
  await position(page, 100);
  await button("Save impact").click();
  await expect(page.getByRole("alert")).toContainText("in order");
  await position(page, 2050);
  await button("Save impact").click();
  await expect(jumps).toBeVisible();
  expect((await jumps.locator("button").allTextContents()).slice(0, 3)).toEqual(
    before.slice(0, 3),
  );
  await expect(button(/^Impact 2.05/)).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  await button("Clubhead trail").click();
  await expect(page.locator(".trail-path")).toHaveCount(0);
  await button("Clear review").click();
  await button("Clear now").click();
  await input.setInputFiles(motion);
  await button("Clubhead trail").click();
  await analyze.click();
  await expect(jumps).toBeVisible({ timeout: 10000 });
  await expect(page.locator(".trail-path")).toHaveCount(0);
  await expect(button("Clubhead trail")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await input.setInputFiles(motion);
  await expect(button("A vs B")).toHaveAttribute("aria-pressed", "true", {
    timeout: 10000,
  });
  await expect(page.getByRole("button", { name: "Edit B" })).toBeVisible();
  await expect(page.locator(".trail-path")).toHaveCount(0);
  expect(network).toEqual([]);
});

test("real local detector rejects an empty scene and releases the viewer", async ({
  page,
  context,
  browserName,
}) => {
  test.setTimeout(55000);
  await page.goto(preview);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await expect(button("Choose a swing")).toBeVisible();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  const blocked: string[] = [];
  const origin = new URL(page.url()).origin;
  context.on("request", (req) => {
    const url = new URL(req.url());
    if (
      req.method() !== "GET" ||
      (url.protocol !== "blob:" && url.origin !== origin)
    )
      blocked.push(req.method());
  });
  await page.locator("input[type=file]").setInputFiles(fixture);
  if (browserName === "webkit" && process.platform === "win32") {
    const alert = page.getByRole("alert");
    await expect(button("Joints").or(alert)).toBeVisible({ timeout: 15000 });
    if (await alert.isVisible()) {
      await expect(alert).toContainText("can’t play");
      return;
    }
  }
  await button("Joints").click();
  if (!(await page.evaluate(() => !!window.OffscreenCanvas))) {
    await expect(
      page.getByText(/browser can’t run body tracking/),
    ).toBeVisible();
  } else {
    const missing = page.getByText(/Can’t see a full golfer/);
    await expect(missing).toBeVisible({ timeout: 25000 });
    await expect(page.locator(".joint-model canvas")).toHaveCount(0);
    await button("Close joints").click();
    await expect
      .poll(async () =>
        page.evaluate(
          async () =>
            (await (await caches.open("swing-pose-assets")).keys()).length,
        ),
      )
      .toBe(2);
    await context.setOffline(true);
    await button("Joints").click();
    await expect(missing).toBeVisible({ timeout: 15000 });
  }
  await button("Close joints").click();
  await expect(button("Joints")).toBeVisible();
  expect(blocked).toEqual([]);
});

test("Auto finds a head and a hip edge on a real setup, then protects kept guides", async ({
  page,
  browserName,
  context,
}) => {
  test.setTimeout(55000);
  await page.setViewportSize({ width: 320, height: 670 });
  await page.goto(preview);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  // Use the licensed down-the-line clip already bundled with Practice.
  await page
    .locator("input[type=file]")
    .setInputFiles("src/assets/swing/pro-line.mp4");
  if (browserName === "webkit" && process.platform === "win32") {
    const alert = page.getByRole("alert");
    await expect(button("Guides").or(alert)).toBeVisible({ timeout: 15000 });
    if (await alert.isVisible()) {
      await expect(alert).toContainText("can’t play");
      return;
    }
  }
  await button("Guides").click();
  const auto = button("Auto draw at setup");
  const head = page.locator(".guide-head");
  const vertical = page.locator(".guide-vertical");
  await auto.click();
  if (!(await page.evaluate(() => !!window.OffscreenCanvas))) {
    await expect(button("Keep").or(button("Head"))).toBeVisible();
    await expect(head).toHaveCount(0);
    return;
  }
  await expect(head).toHaveCount(1, { timeout: 25000 });
  await expect(vertical).toHaveCount(1);
  await expect(button("Keep")).toBeInViewport();
  await position(page, 100);
  await expect(head).toHaveCount(0);
  await expect(button("Keep")).toHaveCount(0);
  await position(page, 0);
  await page.waitForFunction(
    () => document.querySelector("video")?.seeking === false,
  );
  await context.setOffline(true);
  await auto.click();
  await expect(head).toHaveCount(1, { timeout: 12000 });
  await button("Keep").click();
  const center = await head.getAttribute("cx");
  await page
    .getByRole("combobox", { name: "Guide camera angle" })
    .selectOption("faceOn");
  await expect(vertical).toHaveCount(0);
  await expect(head).toHaveAttribute("cx", center!);
  await button("Finish").click();
  await position(page, 600);
  await expect(head).toHaveAttribute("cx", center!);
});

test("on-device tracking follows a synthetic turn, then resets on a backward seek offline", async ({
  page,
  context,
  browserName,
}) => {
  test.setTimeout(55000);
  // The short fixture is rendered from a fictional pose sequence. Use
  // the real worker here, with no private footage or saved measurements.
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto(preview);
  await page
    .locator("input[type=file]")
    .setInputFiles("tests/fixtures/figure-turn.webm");
  if (browserName === "webkit" && process.platform === "win32") {
    const alert = page.getByRole("alert");
    await expect(button("Joints").or(alert)).toBeVisible({ timeout: 15000 });
    if (await alert.isVisible()) {
      await expect(alert).toContainText("can’t play");
      return;
    }
  }
  await button("Joints").click();
  if (!(await page.evaluate(() => !!window.OffscreenCanvas))) {
    await expect(
      page.getByText(/browser can’t run body tracking/),
    ).toBeVisible();
    return;
  }
  const overlay = page.locator(".joint-overlay");
  await expect(overlay).toBeVisible({ timeout: 25000 });
  await context.setOffline(true);
  if (browserName === "chromium") await button("3D").click();
  await page.getByLabel("Playback speed").selectOption("0.25");
  await button("Play").click();
  await expect
    .poll(() =>
      page
        .locator("video")
        .first()
        .evaluate((el: HTMLVideoElement) => el.currentTime),
    )
    .toBeGreaterThan(0.36);
  await expect(
    browserName === "chromium" ? page.locator(".joint-model canvas") : overlay,
  ).toBeVisible();
  await button("Pause").click();
  await position(page, 0);
  if (browserName === "chromium") await button("Joints").click();
  await expect(overlay).toBeVisible();
  await button("Close joints").click();
  await expect(overlay).toHaveCount(0);
});

test("a full body can turn, switch to overhead and clear without a second clip", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Requires a WebGL2 canvas");
  // Feed the renderer a fictional pose. Real model loading is covered separately.
  await page.addInitScript((pose) => {
    const Native = window.Worker;
    window.Worker = class extends Native {
      constructor(url: string | URL, options?: WorkerOptions) {
        if (!String(url).includes("pose-worker-")) {
          super(url, options);
          return;
        }
        const blob = new Blob(
          [
            "const pose=" +
              JSON.stringify(pose) +
              `;let i=0;onmessage=({data})=>{
                i++;
                pose.world.leftElbow.z=.28+.08*Math.sin(i*.32);
                const tip={x:.84-.03*Math.sin(data.ms/220),y:.84-.04*Math.cos(data.ms/220)};
                const sample=structuredClone(pose);
                if (data.ms === 2700) {
                  sample.screen.leftHand.x=.97;
                  sample.screen.rightWrist.x=.1;
                }
                const result={state:'pose',pose:sample,shaft:data.club?{tip,clipped:false}:null};
                if (!data.playback && data.ms>=2650) setTimeout(()=>postMessage(result),350);
                else postMessage(result);
              };postMessage({state:'ready'})`,
          ],
          { type: "text/javascript" },
        );
        super(URL.createObjectURL(blob));
      }
    };
  }, fixtureGolfer());
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto(preview);
  await page
    .locator("input[type=file]")
    .setInputFiles("tests/fixtures/joints.webm");
  await button("Joints").click();
  for (const joint of [
    "leftShoulder",
    "rightShoulder",
    "leftWrist",
    "rightWrist",
    "leftHip",
    "rightHip",
    "leftAnkle",
    "rightAnkle",
  ]) {
    await expect(page.locator('[data-joint="' + joint + '"]')).toHaveCount(1);
  }
  await expect(page.locator(".joint-arc")).toHaveCount(2);
  await expect(page.getByRole("img", { name: /Torso tilt/ })).toBeVisible();
  await button("Angles").click();
  await expect(page.locator(".joint-label, .joint-arc")).toHaveCount(0);
  await expect(page.locator(".joint-history")).toHaveCount(0);
  await button("Angles").click();
  await expect(page.locator(".joint-shaft")).toBeVisible();
  await button("Clubhead trail").click();
  await expect(page.locator(".joint-shaft")).toHaveCount(0);
  await button("Clubhead trail").click();
  await expect(page.locator(".joint-shaft")).toBeVisible();
  await page.getByLabel("Playback speed").selectOption("0.25");
  await button("Play").click();
  await expect(page.locator(".joint-trace")).toBeVisible();
  await expect(page.locator(".joint-history path").first()).toHaveAttribute(
    "d",
    /L/,
  );
  await button("Pause").click();
  await expect(page.locator(".joint-overlay canvas")).toHaveCount(0);
  await expect(page.locator(".joint-trace")).toBeVisible();
  await position(page, 0);
  await expect(page.locator(".joint-trace")).toHaveCount(0);
  await expect(page.locator(".joint-shaft")).toBeVisible();
  await button("3D").click();
  const canvas = page.getByRole("img", { name: /Estimated full-body/ });
  await expect(canvas).toBeVisible();
  await expect(page.getByText(/3D is unavailable/)).toHaveCount(0);
  const slider = page.getByRole("slider", { name: "Rotate 3D view" });
  await expect(slider).toHaveValue("0");
  await slider.press("ArrowRight");
  await expect(slider).toHaveValue("1");
  // A late or unreliable frame must never expose the video under 3D.
  const model = page.locator(".joint-model");
  const shot = page.locator(".swing-films > .swing-shot");
  const originalCanvas = await canvas.elementHandle();
  for (const ms of [2700, 2840, 2900]) {
    await position(page, ms);
    await expect(model).toHaveAttribute("aria-busy", "true");
    await expect(shot).toHaveCSS("opacity", "0");
    await expect(canvas).toBeVisible();
  }
  await expect(model).toHaveAttribute("aria-busy", "false");
  await expect(canvas).toBeVisible();
  await expect(slider).toHaveValue("1");
  await position(page, 2700);
  await expect(page.getByText("3D pose unclear")).toBeVisible();
  await expect(canvas).toBeHidden();
  await expect(shot).toHaveCSS("opacity", "0");
  await position(page, 0);
  await expect(canvas).toBeVisible();
  expect(await originalCanvas?.evaluate((el) => el.isConnected)).toBe(true);
  await expect(slider).toHaveValue("1");
  const lines = button("Lines");
  await expect(lines).toHaveAttribute("aria-pressed", "true");
  await lines.click();
  await expect(lines).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".joint-legend span")).toHaveCount(0);
  await expect(slider).toHaveValue("1");
  await lines.click();
  await expect(page.locator(".joint-legend span")).toHaveCount(2);
  // Let the video advance with the 3D viewer open. A rotated camera and
  // its controls should survive both playing and pausing the estimator.
  await button("Play").click();
  await expect
    .poll(() =>
      page
        .locator("video")
        .first()
        .evaluate((el: HTMLVideoElement) => el.currentTime),
    )
    .toBeGreaterThan(0.2);
  await button("Pause").click();
  await expect(canvas).toBeVisible();
  await expect(slider).toHaveValue("1");
  await button("Overhead").click();
  await expect(button("Overhead")).toHaveAttribute("aria-pressed", "true");
  await button("Reset view").click();
  await expect(slider).toHaveValue("0");
  await expect(button("Overhead")).toHaveAttribute("aria-pressed", "false");
  await page.setViewportSize({ width: 1440, height: 900 });
  await button("Shrink").click();
  const tools = await page.locator(".swing-viewer-bar").boundingBox();
  const player = await page.locator(".swing-deck").boundingBox();
  expect(tools?.width).toEqual(player?.width);
  await button("Enlarge").click();
  await page.setViewportSize({ width: 874, height: 402 });
  await button("Overhead").click({ trial: true });
  await button("Side by side").click();
  await expect(page.locator(".joint-model")).toHaveAttribute(
    "data-side",
    "true",
  );
  await expect(page.locator(".swing-shot").first()).toHaveCSS("opacity", "1");
  await button("Side by side").click();
  await button("Close joints").click();
  await expect(canvas).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 670 });
  await page.getByRole("button", { name: /^Analyze swing/ }).click();
  const impact = page.getByRole("button", { name: /^Impact / });
  await expect(impact).toBeVisible({ timeout: 15000 });
  await button("Joints").click();
  await button("3D").click();
  await expect(canvas).toBeVisible();
  await expect(page.locator("dialog:modal")).toBeVisible();
  await impact.click();
  await button("Smooth 3D").click();
  await expect(
    page.getByRole("button", { name: /Smooth 3D · On/ }),
  ).toBeVisible({ timeout: 15000 });
  await button("Joints").click();
  const path = page.getByLabel("Motion path");
  await path.selectOption("Head");
  await expect(page.getByRole("img", { name: /Head path/ })).toBeVisible();
  await path.selectOption("Hips");
  await expect(page.getByRole("img", { name: /Hips path/ })).toBeVisible();
  const jumps = await page
    .getByRole("group", { name: "Jump to a checkpoint" })
    .boundingBox();
  expect(jumps && jumps.y + jumps.height).toBeLessThanOrEqual(670);
  await button("Close joints").click();
  await button("Clear review").click();
  await button("Clear now").click();
  await expect(page.locator("video, .joint-overlay, canvas")).toHaveCount(0);
});

test("match two local swings, play the pro videos and clear the review offline", async ({
  page,
  browserName,
  context,
}) => {
  test.setTimeout(55000);
  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto(preview);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const pick = page.locator(".swing-review input[type=file]");
  const slider = page.getByRole("slider", { name: "Clip position" });
  await expect(button("Choose a swing")).toBeVisible();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await context.setOffline(true);
  const network: string[] = [];
  page.on("request", (req) => {
    if (req.method() !== "GET" || req.url().includes("steady.webm"))
      network.push(req.method());
  });
  // Test that each temporary video URL is revoked, including failed
  // replacements. Keep the URLs inside this page and only read a count.
  await page.evaluate(() => {
    const opened = new Set<string>();
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    const updateCount = () => {
      document.body.dataset.openVideos = String(opened.size);
    };
    URL.createObjectURL = (file) => {
      const url = create(file);
      if (file instanceof File) opened.add(url);
      updateCount();
      return url;
    };
    URL.revokeObjectURL = (url) => {
      opened.delete(url);
      updateCount();
      revoke(url);
    };
  });
  await pick.setInputFiles(fixture);
  // The Windows WebKit port can reject even a small local WebM.
  if (browserName === "webkit" && process.platform === "win32") {
    const alert = page.getByRole("alert");
    await expect(alert.or(slider)).toBeVisible({ timeout: 21000 });
    if (await alert.isVisible()) {
      await expect(alert).toContainText("can’t play");
      await button("Back to swing review").click();
      await expect(button("Choose a swing")).toBeVisible();
      expect(network).toEqual([]);
      return;
    }
  }
  await expect(slider).toBeVisible({ timeout: 21000 });
  await expect(page.locator("body")).toHaveAttribute("data-open-videos", "1");
  await expect(page.locator("dialog:modal")).toBeVisible();
  await expect(button("Mark takeaway")).toHaveCount(0);
  await expect(slider).toHaveValue("0");
  await button("Play video").click();
  await expect(button("Pause")).toBeVisible();
  await page.getByLabel("Playback speed").selectOption("0.25");
  await expect(page.locator("video")).toHaveJSProperty("playbackRate", 0.25);
  await button("Pause").click();
  await expect(page.locator(".trail-path")).toHaveCount(0);
  const surface = page.locator(".swing-draw-surface");
  const shaft = page.locator(".guide-shaft");
  const head = page.locator(".guide-head");
  const line = page.locator(".guide-vertical");
  await button("Guides").click();
  await expect(page.getByText(/No clear match/)).toBeVisible();
  const camera = page.getByRole("combobox", { name: "Guide camera angle" });
  await camera.selectOption("faceOn");
  await expect(page.getByText("Suggested shaft and ball lines")).toBeVisible();
  await expect(line).toHaveCount(1);
  await button("Dismiss").click();
  await expect(shaft).toHaveCount(0);
  await expect(line).toHaveCount(0);
  await button("Auto draw at setup").click();
  await button("Keep").click();
  await expect(shaft).toHaveCount(1);
  await expect(line).toHaveCount(1);
  await camera.selectOption("downLine");
  await expect(shaft).toHaveCount(1);
  await expect(line).toHaveCount(0);
  await button("Clear drawings").click();
  await surface.click({ position: { x: 90, y: 150 } });
  await expect(page.getByText("Now tap the grip.")).toBeVisible();
  await surface.click({ position: { x: 40, y: 80 } });
  await expect(shaft).toHaveCount(1);
  await button("Head").click();
  await surface.click({ position: { x: 60, y: 35 } });
  await expect(head).toHaveCount(1);
  await button("Clear drawings").click();
  await expect(shaft).toHaveCount(0);
  await expect(head).toHaveCount(0);
  await button("Undo drawing").click();
  await button("Finish").click();
  await position(page, 900);
  await expect(shaft).toHaveCount(1);
  await expect(head).toHaveCount(1);
  await button("Done").click();
  await expect(page.locator("video")).toHaveCount(0);
  await expect(page.locator("body")).toHaveAttribute("data-open-videos", "0");
  await pick.setInputFiles(fixture);
  await expect(slider).toHaveValue("0");
  await expect(head).toHaveCount(0);
  await expect(shaft).toHaveCount(0);
  await position(page, 680);
  await button("Shrink").click();
  await button("Enlarge").click();
  await page.getByRole("button", { name: /^Analyze swing/ }).click();
  await expect(page.getByText(/Couldn’t separate all four/)).toBeVisible({
    timeout: 10000,
  });
  await expect(slider).toHaveValue("680");
  const markPositions = page.getByRole("button", { name: /^Mark positions/ });
  await markPositions.click();
  await button("Mark takeaway").click();
  await button("Back to video").click();
  await expect(slider).toHaveValue("680");
  await expect(button("Mark top")).toHaveCount(0);
  await markPositions.click();
  await expect(slider).toHaveValue("0");
  await button("Mark takeaway").click();
  await button("Mark top").click();
  await expect(page.getByRole("alert")).toContainText("Move forward");
  await slider.press("ArrowRight");
  await expect(slider).toHaveValue("1");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await position(page, 900);
  await button("Mark top").click();
  await button("Redo previous mark").click();
  await expect(slider).toHaveValue("900");
  await button("Mark top").click();
  await position(page, 1100);
  await button("Mark delivery").click();
  await position(page, 1190);
  await button("Next frame").click();
  await expect
    .poll(async () => Number(await slider.inputValue()))
    .toBeGreaterThan(1190);
  await position(page, 1200);
  await button("Mark impact & review").click();
  await expect(page.getByRole("table", { name: "Swing timing" })).toContainText(
    "3.0:1",
  );
  await button("Pro view").click();
  const pro = page.locator(".swing-shot:nth-child(2) video");
  const referenceTime = () =>
    pro.evaluate((node: HTMLVideoElement) =>
      node.seeking ? -1 : Math.round(node.currentTime * 1000),
    );
  await expect(pro).toHaveAttribute("aria-label", /Suvichaya.*down the line/);
  await expect(pro).toHaveJSProperty("muted", true);
  await expect.poll(referenceTime).toBeGreaterThan(400);
  const first = await referenceTime();
  await expect.poll(referenceTime).toBeGreaterThan(first + 80);
  await page.getByRole("button", { name: /Top 0.90/ }).click();
  await expect.poll(referenceTime).toBe(1558);
  await expect(pro).toHaveJSProperty("paused", true);
  await button("Replay both").click();
  await expect(button("Pause")).toBeVisible();
  await expect.poll(referenceTime).toBeLessThan(1558);
  await page.getByRole("button", { name: /Impact 1.20/ }).click();
  await expect.poll(referenceTime).toBe(2083);
  await page
    .getByRole("combobox", { name: "Pro swing" })
    .selectOption("transition");
  await expect(pro).toHaveAttribute("aria-label", /Dustin Johnson/);
  await expect.poll(referenceTime).toBe(425);
  await position(page, 0);
  await expect(page.getByText("Starts at Top")).toBeVisible();
  await page.getByRole("button", { name: /Impact 1.20/ }).click();
  await expect(page.getByRole("table")).toHaveCount(0);
  await button("Guides").click();
  await button("Hips").click();
  await surface.click();
  await button("Finish").click();
  await expect(line).toHaveCount(1);
  await button("Enlarge").click();
  await button("D. Johnson").click();
  await expect(button("Clubhead trail")).toHaveCount(0);
  await expect(page.locator("dialog:modal")).toHaveAttribute(
    "data-pane",
    "second",
  );
  await button("Both").click();
  await expect(button("Clubhead trail")).toBeVisible();
  await button("Done").click();
  await expect(slider).toHaveValue("1200");
  // Simulate a missing public asset, then a phone which allows only
  // the primary video to play. Recovery must preserve the player's clip.
  await page.evaluate(() => {
    const original = window.fetch.bind(window);
    window.fetch = (...args) => {
      if (String(args[0]).includes("pro-face-")) {
        window.fetch = original;
        return Promise.resolve(new Response(null, { status: 503 }));
      }
      return original(...args);
    };
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this.getAttribute("aria-label")?.includes("Suvichaya"))
        return Promise.reject(
          new DOMException("Second decoder blocked", "NotAllowedError"),
        );
      return play.call(this);
    };
  });
  await button("Face-on").click();
  await expect(line).toHaveCount(0);
  await button("Retry pro video").click();
  await expect(pro).toHaveAttribute("aria-label", /Suvichaya.*face-on/);
  await expect.poll(referenceTime).toBe(2408);
  await expect(slider).toHaveValue("1200");
  await page.getByRole("button", { name: /^Delivery / }).click();
  await expect.poll(referenceTime).toBe(2316);
  await button("Replay both").click();
  await expect.poll(referenceTime).toBeLessThan(1200);
  await expect.poll(referenceTime).toBeGreaterThan(1200);
  await expect(pro).toHaveJSProperty("paused", true);
  await page.getByRole("button", { name: /Impact 1.20/ }).click();
  await button("Guides").click();
  await button("Dismiss").click();
  await button("Ball").click();
  await surface.press("ArrowRight");
  await surface.press("Enter");
  await button("Finish").click();
  expect(Number(await line.getAttribute("x1"))).toBeCloseTo(0.505 * 0.75, 5);
  await button("Enlarge").click();
  await button("Suvichaya").click();
  await expect(page.locator("dialog:modal")).toHaveAttribute(
    "data-pane",
    "second",
  );
  await button("Done").click();
  await pick.setInputFiles(unreadable);
  await button("Back to swing review").click();
  await expect(button("Pro view")).toHaveAttribute("aria-pressed", "true");
  await pick.setInputFiles(fixture);
  await expect(slider).toBeVisible({ timeout: 21000 });
  await expect(page.getByText(/Couldn’t separate all four/)).toBeVisible();
  for (const [label, time] of [
    ["takeaway", 100],
    ["top", 800],
    ["delivery", 990],
    ["impact & review", 1140],
  ] as const) {
    await position(page, time);
    await button("Mark " + label).click();
  }
  await expect(page.getByText(/0.20 s longer in A/)).toBeVisible();
  await expect(button("Face-on")).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /Delivery 1.10/ }).click();
  await expect(
    page.getByRole("heading", { name: "Delivery", exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.locator("video").evaluateAll((videos) =>
        videos.map((video) => {
          if (!(video instanceof HTMLVideoElement))
            throw new Error("Expected a video");
          return Math.round(video.currentTime * 1000);
        }),
      ),
    )
    .toEqual([1100, 990]);
  await button("Overlay").click();
  const mix = page.getByRole("slider", { name: "Swing B opacity" });
  await mix.press("Home");
  const bFilm = page.locator(".swing-films .swing-shot").nth(1);
  await expect(bFilm).toHaveCSS("opacity", "0");
  const hold = button("Hold for B");
  await hold.focus();
  await page.keyboard.down("Space");
  await expect(bFilm).toHaveCSS("opacity", "1");
  await page.keyboard.up("Space");
  await expect(bFilm).toHaveCSS("opacity", "0");
  await button("Enlarge").click();
  await page.setViewportSize({ width: 568, height: 320 });
  await expect(page.getByRole("button", { name: /^Impact / })).toBeInViewport({
    ratio: 0.96,
  });
  await button("Done").click();
  await page.setViewportSize({ width: 390, height: 844 });
  await button("Split").click();
  await button("Edit B").click();
  await page.getByLabel("Clip is already in slow motion").check();
  for (const label of ["takeaway", "top", "delivery", "impact & review"])
    await button("Mark " + label).click();
  await expect(page.getByText(/Timing is hidden/)).toBeVisible();
  await expect(line).toHaveCount(1);
  await expect(page.getByText("Test one change")).toHaveCount(0);
  await button("Clear review").click();
  await button("Clear now").click();
  await expect(page.locator(".swing-picture")).toHaveCount(0);
  await expect(button("Choose a swing")).toBeVisible();
  await expect(page.locator("video")).toHaveCount(0);
  await expect(page.locator("body")).toHaveAttribute("data-open-videos", "0");
  expect(network).toEqual([]);
});

test("impact replay loops the strike, zooms and lets the player step or loop a different interval offline", async ({
  page,
  context,
  browserName,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(preview);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const slider = page.getByRole("slider", { name: "Clip position" });
  await expect(button("Choose a swing")).toBeVisible();
  await context.setOffline(true);
  await page
    .locator("input[type=file]")
    .setInputFiles("tests/fixtures/swing-motion.webm");
  if (browserName === "webkit" && process.platform === "win32") {
    const alert = page.getByRole("alert");
    await expect(alert.or(slider)).toBeVisible({ timeout: 15000 });
    if (await alert.isVisible()) {
      await expect(alert).toContainText("can’t play");
      return;
    }
  }
  await button("Impact replay").click();
  await expect(button("Stop loop")).toBeVisible({ timeout: 12000 });
  const speed = page.getByLabel("Playback speed");
  await expect(speed).toHaveValue("0.25");
  await expect(button("Pause")).toBeVisible();
  await expect
    .poll(() => page.locator(".trail-return").count())
    .toBeGreaterThan(0);
  await button("Pause").click();
  await button("Stop loop").click();
  const delivery = page.getByRole("button", { name: /^Delivery / });
  await delivery.click();
  await expect(page.getByText(/Shaft closest to horizontal/)).toBeVisible();
  const start = Number(await slider.inputValue());
  expect(Math.abs(start - 1867)).toBeLessThan(38);
  await button("Next frame").click();
  expect(Number(await slider.inputValue())).toBeGreaterThan(start);
  await button("Previous frame").click();
  expect(Number(await slider.inputValue())).toBeLessThanOrEqual(start);
  await button("Zoom in").click();
  await expect(button("Reset zoom")).toBeVisible();
  await button("Play video").dblclick();
  await expect(button("Zoom in")).toBeVisible();
  await expect(button("Play")).toBeVisible();
  await speed.selectOption("0.1");
  await expect(speed).toHaveValue("0.1");
  await speed.selectOption("0.5");
  await button("Loop playback").click();
  await page.getByLabel("Loop start").press("Home");
  await page.getByLabel("Loop end").press("Home");
  await button("Loop selection").click();
  await expect(button("Stop loop")).toBeVisible();
  await expect(button("Pause")).toBeVisible();
  await expect
    .poll(async () => Number(await slider.inputValue()))
    .toBeLessThan(155);
  await position(page, 800);
  await expect(button("Loop playback")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

test("face-on Delivery shows the level shaft in the bundled slow-motion film", async ({
  page,
  browserName,
}) => {
  test.setTimeout(55000);
  await page.goto(preview);
  await page.getByRole("button", { name: "Choose a swing" }).waitFor();
  await page.getByRole("button", { name: "Face-on", exact: true }).click();
  await page
    .locator("input[type=file]")
    .setInputFiles("src/assets/swing/pro-face.mp4");
  if (browserName === "webkit" && process.platform === "win32") {
    const alert = page.getByRole("alert");
    await expect(
      alert.or(page.getByRole("button", { name: "Analyze swing" })),
    ).toBeVisible({ timeout: 15000 });
    if (await alert.isVisible()) {
      await expect(alert).toContainText("can’t play");
      return;
    }
  }
  await page.getByRole("button", { name: "Analyze swing" }).click();
  await page
    .getByRole("button", { name: /^Delivery / })
    .click({ timeout: 16000 });
  const slider = page.getByRole("slider", { name: "Clip position" });
  const picked = Number(await slider.inputValue());
  // The shaft is level in these two repeated exposures of the public edit.
  expect(picked).toBeGreaterThanOrEqual(2300);
  expect(picked).toBeLessThan(2334);
  await expect(page.getByText(/Shaft closest to horizontal/)).toBeVisible();
  await page.getByRole("button", { name: "Next frame" }).click();
  expect(Number(await slider.inputValue())).toBeGreaterThan(picked);
  if (browserName === "chromium") {
    // A duplicate of the same licensed clip should not produce an invented change.
    await page
      .locator("input[type=file]")
      .setInputFiles("src/assets/swing/pro-face.mp4");
    await page
      .getByRole("button", { name: "Match setup" })
      .click({ timeout: 16000 });
    await expect(page.locator(".ghost-bounds")).toBeVisible({ timeout: 20000 });
    await expect(
      page.getByRole("button", { name: /Largest visible change/ }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Reset fit" }).click();
    await expect(page.locator(".ghost-bounds")).toHaveCount(0);
  }
});
