import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname } from "node:path";
import { expect, test } from "@playwright/test";

const buildDirectory = new URL("../../dist/", import.meta.url);
const contentTypes: Record<string, string> = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};

test("a service worker update waits for the active scorecard to save", async ({
  page,
}) => {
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
    await page.getByRole("button", { name: "Continue to score" }).click();
    const total = page.getByRole("spinbutton", { name: "Total strokes" });
    await total.fill("501");
    await expect(
      page.getByText("Fix the invalid number to save these changes."),
    ).toBeVisible();
    await page.waitForFunction(
      () => navigator.serviceWorker.controller !== null,
    );

    workerRevision += 1;
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration) throw new Error("The service worker is unavailable.");
      await registration.update();
    });
    const notice = page.getByRole("complementary", { name: "App update" });
    const update = notice.getByRole("button", { name: "Update", exact: true });
    await expect(
      notice.getByText("Finish saving the scorecard before updating."),
    ).toBeVisible();
    await expect(update).toBeDisabled();

    await total.fill("42");
    await expect(page.getByText("Draft saved on this device")).toBeVisible();
    await expect(update).toBeEnabled();
    const firstLoad = await page.locator("html").getAttribute("data-test-load");
    expect(firstLoad).toBeTruthy();
    await update.click();
    await expect
      .poll(async () => page.locator("html").getAttribute("data-test-load"))
      .not.toBe(firstLoad);
    await expect(total).toHaveValue("42");
    await expect(page.getByText("Draft saved on this device")).toBeVisible();
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
