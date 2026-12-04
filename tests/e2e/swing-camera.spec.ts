import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const path = "/preview/player/practice/swing";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

test("an imported swing opens on its reversible loop, with no camera permission or late seek", async ({
  page,
  context,
  browserName,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "MediaRecorder", { value: undefined });
  });
  await page.goto(path);
  await button(page, "Choose a swing").waitFor();
  await expect(button(page, "Record swing")).toHaveCount(0);
  await context.setOffline(true);
  const pick = page.locator("input[type=file]");
  // Synthetic swing-motion.webm with two seconds of still setup and three of finish.
  const clip = "tests/fixtures/padded-swing.mp4";
  await pick.setInputFiles(clip);
  const slider = page.getByRole("slider", { name: "Clip position" });
  if (browserName === "webkit" && process.platform === "win32") {
    const problem = page.getByRole("alert");
    await expect(slider.or(problem)).toBeVisible();
    if (await problem.isVisible()) {
      await expect(problem).toContainText("can’t play");
      return;
    }
  }
  await expect(button(page, "Stop loop")).toBeVisible();
  await expect(page.locator("video")).toHaveJSProperty("paused", true);
  expect(Number(await slider.inputValue())).toBeGreaterThan(1850);
  expect(Number(await slider.inputValue())).toBeLessThan(2800);
  const region = page.locator(".swing-loop-region");
  const original = await region.getAttribute("style");
  await slider.press("Home");
  await expect(slider).toHaveValue("0");
  await button(page, "Loop playback").click();
  await button(page, "Loop full swing").click();
  await expect(button(page, "Pause")).toBeVisible();
  await expect(region).toHaveAttribute("style", original!);
  await button(page, "Done").click();
  await pick.setInputFiles(clip);
  await slider.press("End");
  const chosen = await slider.inputValue();
  await page.waitForTimeout(3300);
  await expect(slider).toHaveValue(chosen);
  await button(page, "Loop playback").click();
  await expect(
    page.getByRole("dialog", { name: "Loop playback" }),
  ).toBeVisible();
  await expect(button(page, "Loop full swing")).toHaveCount(0);
});

test("camera access is optional, a late grant is released, and hiding the page cancels a take", async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "Uses canvas capture to simulate a camera.",
  );
  await page.addInitScript(() => {
    const seen = document.createElement("canvas");
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        const body = document.body;
        const count = Number(body.dataset.requests ?? 0) + 1;
        body.dataset.requests = String(count);
        if (count === 1) throw new DOMException("Denied", "NotAllowedError");
        const stream = seen.captureStream(25);
        const ctx = seen.getContext("2d")!;
        const track = stream.getVideoTracks()[0]!;
        if (count === 2)
          await new Promise<void>((resolve) =>
            window.addEventListener("grant", () => resolve(), { once: true }),
          );
        const paint = () => {
          if (track.readyState === "ended") {
            body.dataset.released = String(count);
            return;
          }
          ctx.fillRect(0, 0, 200, 100);
          requestAnimationFrame(paint);
        };
        paint();
        return stream;
      },
    });
  });
  await page.goto(path);
  const open = button(page, "Record swing");
  await open.waitFor();
  const body = page.locator("body");
  await expect(body).not.toHaveAttribute("data-requests", /./);
  await open.click();
  await expect(page.getByRole("alert")).toContainText("Camera access is off");
  await button(page, "Try again").click();
  await button(page, "Cancel").click();
  await page.evaluate(() => window.dispatchEvent(new Event("grant")));
  await expect(body).toHaveAttribute("data-released", "2");
  await open.click();
  await button(page, "Switch camera").click();
  await expect(body).toHaveAttribute("data-released", "3");
  await button(page, "Start recording").click();
  await expect(button(page, "Stop recording")).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(body).toHaveAttribute("data-released", "4");
  await expect(open).toBeVisible();
  await expect(page.locator("video")).toHaveCount(0);
});

for (const format of ["default", "WebM"]) {
  test(
    "silent " +
      format +
      " capture releases video before hands-free replay offline",
    async ({ page, context, browserName }) => {
      test.skip(
        browserName !== "chromium",
        "Uses canvas capture and a synthetic WebM camera source.",
      );
      test.setTimeout(38000);
      await page.goto(path);
      await button(page, "Choose a swing").waitFor();
      await context.setOffline(true);
      const sent: string[] = [];
      page.on("request", (req) => {
        if (!req.url().startsWith("blob:") && !req.url().startsWith("data:"))
          sent.push(req.method());
      });
      await page.evaluate(
        async ({ webm, clip }) => {
          if (webm) {
            const support = MediaRecorder.isTypeSupported.bind(MediaRecorder);
            MediaRecorder.isTypeSupported = (type) =>
              type.includes("webm") && support(type);
          }
          const v = document.createElement("video");
          v.muted = true;
          v.playsInline = true;
          const blob = new Blob(
            [Uint8Array.from(atob(clip), (x) => x.charCodeAt(0))],
            { type: "video/webm" },
          );
          v.src = URL.createObjectURL(blob);
          await new Promise<void>(
            (resolve) => (v.onloadeddata = () => resolve()),
          );
          const c = document.createElement("canvas");
          c.width = v.videoWidth;
          c.height = v.videoHeight;
          const ctx = c.getContext("2d")!;
          Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
            value: async (options: MediaStreamConstraints) => {
              document.body.dataset.silent = String(options.audio === false);
              const stream = c.captureStream(30);
              const track = stream.getVideoTracks()[0]!;
              function draw() {
                if (track.readyState === "ended") {
                  document.body.dataset.stopped = "yes";
                  URL.revokeObjectURL(v.src);
                  return;
                }
                ctx.drawImage(v, 0, 0);
                // Repainting an identical paused video can be optimized
                // away. A one-pixel clock keeps the test stream live.
                ctx.fillStyle =
                  Math.floor(performance.now() / 40) % 2 ? "#eee" : "#aaa";
                ctx.fillRect(0, 0, 1, 1);
                requestAnimationFrame(draw);
              }
              draw();
              window.addEventListener("swing", () => void v.play(), {
                once: true,
              });
              return stream;
            },
          });
        },
        {
          webm: format === "WebM",
          clip: readFileSync("tests/fixtures/swing-motion.webm").toString(
            "base64",
          ),
        },
      );
      await button(page, "Record swing").click();
      await button(page, "Start recording").click();
      await expect(page.locator("body")).toHaveAttribute("data-silent", "true");
      await expect(button(page, "Stop recording")).toBeVisible();
      await page.waitForTimeout(700);
      await page.evaluate(() => window.dispatchEvent(new Event("swing")));
      await expect(button(page, "Pause")).toBeVisible({ timeout: 11000 });
      await expect(page.locator("body")).toHaveAttribute("data-stopped", "yes");
      await expect(button(page, "Stop loop")).toBeVisible();
      await expect(page.getByLabel("Playback speed")).toHaveValue("0.5");
      const loop = page.locator(".swing-loop-region");
      expect(
        await loop.evaluate((el) => parseFloat((el as HTMLElement).style.left)),
      ).toBeGreaterThan(5);
      await button(page, "Pause").click();
      await button(page, "Done").click();
      await expect(page.locator("video")).toHaveCount(0);
      expect(sent).toEqual([]);
    },
  );
}
