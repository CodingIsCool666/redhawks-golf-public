import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://127.0.0.1:4173";
const rankingFlow = "**/ranking-flow.spec.ts";
const assignmentFlow = "**/drill-assignment.spec.ts";
const seasonFlow = "**/season-rollover.spec.ts";
const sharedTeamFlows = [rankingFlow, assignmentFlow, seasonFlow];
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
  // Avoid competing for video decode and software rendering on hosted Macs.
  workers: process.env.CI && process.platform === "darwin" ? 1 : 2,
  expect: { timeout: 12_000 },
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: desktop,
      testIgnore: sharedTeamFlows,
    },
    {
      name: "webkit",
      use: phone,
      testIgnore: sharedTeamFlows,
      // Concurrent WebKit workflows share the emulator's long-poll transport.
      workers: 1,
    },
    // Each assignment preparation occupies the team's unpublished slot.
    {
      name: "assignment-chromium",
      use: desktop,
      testMatch: assignmentFlow,
      dependencies: ["chromium", "webkit"],
    },
    {
      name: "assignment-webkit",
      use: phone,
      testMatch: assignmentFlow,
      dependencies: ["assignment-chromium"],
    },
    // E04 resets shared team fixtures after the ordinary coach workflows.
    {
      name: "ranking-chromium",
      use: desktop,
      testMatch: rankingFlow,
      dependencies: ["assignment-webkit"],
    },
    {
      name: "ranking-webkit",
      use: phone,
      testMatch: rankingFlow,
      dependencies: ["ranking-chromium"],
    },
    {
      name: "season-chromium",
      use: desktop,
      testMatch: seasonFlow,
      dependencies: ["ranking-webkit"],
    },
    {
      name: "season-webkit",
      use: phone,
      testMatch: seasonFlow,
      dependencies: ["season-chromium"],
    },
  ],
  webServer: {
    command: "npm run preview -- --bypass-lock",
    url: baseURL,
    reuseExistingServer: false,
  },
});
