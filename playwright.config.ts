import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://127.0.0.1:4173";
const rankingFlow = "**/ranking-flow.spec.ts";
const desktop = {
  ...devices["Desktop Chrome"],
  viewport: { width: 1440, height: 900 },
};
const phone = { ...devices["iPhone 13"] };

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/globalSetup.ts",
  forbidOnly: Boolean(process.env.CI),
  // Both browser projects share one Auth and Firestore emulator.
  workers: 2,
  expect: { timeout: 12_000 },
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: desktop,
      testIgnore: rankingFlow,
    },
    { name: "webkit", use: phone, testIgnore: rankingFlow },
    // Publication tests for E04 use the same fictional team. Run their
    // mutations after the other browser projects and one browser at a time.
    {
      name: "ranking-chromium",
      use: desktop,
      testMatch: rankingFlow,
      dependencies: ["chromium", "webkit"],
    },
    {
      name: "ranking-webkit",
      use: phone,
      testMatch: rankingFlow,
      dependencies: ["ranking-chromium"],
    },
  ],
  webServer: {
    command: "npm run preview -- --bypass-lock",
    url: baseURL,
    reuseExistingServer: false,
  },
});
