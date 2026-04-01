import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname } from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const buildDirectory = new URL("../../dist/", import.meta.url);
const contentTypes: Record<string, string> = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};

async function setDraftStorageFull(page: Page, full: boolean) {
  await page.evaluate((value) => {
    document.documentElement.dataset.testDraftStorageFull = String(value);
  }, full);
}

async function checkForUpdate(page: Page) {
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) throw new Error("The service worker is unavailable.");
    await registration.update();
  });
}

async function acceptUpdate(page: Page) {
  const update = page
    .getByRole("complementary", { name: "App update" })
    .getByRole("button", { name: "Update", exact: true });
  await expect(update).toBeEnabled();
  const load = await page.locator("html").getAttribute("data-test-load");
  expect(load).toBeTruthy();
  await update.click();
  await expect
    .poll(async () => page.locator("html").getAttribute("data-test-load"))
    .not.toBe(load);
}

test("an app update and worker rollback preserve the locally saved scorecard", async ({
  page,
}, testInfo) => {
  test.setTimeout(65_000);
  const password = process.env.REDHAWKS_E2E_PASSWORD;
  if (!password)
    throw new Error("The emulator fixture password was not initialized.");
  let workerRevision = 1;
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url ?? "/", "http://127.0.0.1");
    const staticAsset =
      /^\/(?:(?:assets|icons)\/[\w.-]+|manifest\.webmanifest|workbox-[\w-]+\.js|sw\.js)$/.test(
        pathname,
      );
    const path = staticAsset ? pathname.slice(1) : "index.html";
    try {
      const file = await readFile(new URL(path, buildDirectory));
      response.setHeader(
        "Content-Type",
        contentTypes[extname(path)] ?? "application/octet-stream",
      );
      response.setHeader("Cache-Control", "no-store");
      response.end(
        pathname === "/sw.js"
          ? `${file.toString("utf8")}\n// Browser smoke build ${workerRevision}\n`
          : file,
      );
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  try {
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("The update preview has no port.");
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        document.documentElement.dataset.testLoad = crypto.randomUUID();
      });
      for (const method of ["add", "put"] as const) {
        const write = IDBObjectStore.prototype[method];
        IDBObjectStore.prototype[method] = function (
          this: IDBObjectStore,
          ...input: Parameters<typeof write>
        ) {
          if (
            this.name === "roundDrafts" &&
            document.documentElement?.dataset.testDraftStorageFull === "true"
          ) {
            throw new DOMException("Test quota reached", "QuotaExceededError");
          }
          return write.apply(this, input);
        };
      }
    });
    await page.goto(`http://127.0.0.1:${address.port}/player/rounds/new`);
    await page.getByLabel("Email", { exact: true }).fill("player@example.test");
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page
      .getByRole("combobox", { name: "Course", exact: true })
      .selectOption("$other");
    await page.getByLabel("Course name").fill("Update Test Course");
    await page
      .getByRole("combobox", { name: "Holes played" })
      .selectOption("front9");
    const start = page.getByRole("button", { name: "Continue to score" });
    const storageError = page.getByText(
      "This device is out of space for the draft. Free up space and try again.",
    );
    await setDraftStorageFull(page, true);
    await start.click();
    await expect(storageError).toBeVisible();
    await expect(page.getByLabel("Course name")).toHaveValue(
      "Update Test Course",
    );
    await setDraftStorageFull(page, false);
    await start.click();
    const total = page.getByRole("spinbutton", { name: "Total strokes" });
    await total.fill("42");
    await expect(page.getByText("Draft saved on this device")).toBeVisible();
    await total.fill("501");
    await expect(
      page.getByText("Fix the invalid number to save these changes."),
    ).toBeVisible();
    await page.waitForFunction(
      () => navigator.serviceWorker.controller !== null,
    );

    workerRevision += 1;
    await checkForUpdate(page);
    const notice = page.getByRole("complementary", { name: "App update" });
    const update = notice.getByRole("button", { name: "Update", exact: true });
    await expect(
      notice.getByText("Finish saving the scorecard before updating."),
    ).toBeVisible();
    await expect(update).toBeDisabled();

    const review = page.getByRole("button", { name: "Review round" });
    await setDraftStorageFull(page, true);
    await total.fill("44");
    await expect(storageError).toBeVisible();
    await expect(update).toBeDisabled();
    await review.click();
    await expect(review).toBeEnabled();
    await expect(storageError).toBeVisible();
    await expect(total).toHaveValue("44");
    await expect(page.getByRole("button", { name: "Save round" })).toHaveCount(
      0,
    );
    const viewport = page.viewportSize();
    if (viewport && viewport.width <= 820) {
      const reviewBox = await review.boundingBox();
      const noticeBox = await notice.boundingBox();
      if (!reviewBox || !noticeBox)
        throw new Error(
          "The mobile review and update controls must be visible.",
        );
      expect(noticeBox.y).toBeGreaterThanOrEqual(
        reviewBox.y + reviewBox.height,
      );
    }
    await page.screenshot({
      path: testInfo.outputPath("draft-storage-full.png"),
      fullPage: true,
    });
    await setDraftStorageFull(page, false);
    await review.click();
    await expect(
      page.getByRole("heading", { name: "Review round" }),
    ).toBeVisible();
    await expect(page.getByText("Draft saved on this device")).toBeVisible();
    await acceptUpdate(page);
    await expect(total).toHaveValue("44");
    await expect(page.getByText("Draft saved on this device")).toBeVisible();

    await total.fill("45");
    await expect(page.getByText("Draft saved on this device")).toBeVisible();
    workerRevision = 1;
    await checkForUpdate(page);
    await acceptUpdate(page);
    await expect(total).toHaveValue("45");
    await expect(page.getByText("Draft saved on this device")).toBeVisible();
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
