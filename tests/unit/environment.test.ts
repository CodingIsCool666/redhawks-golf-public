import { describe, expect, it } from "vitest";
import { parseDemoEnvironment } from "../../src/infrastructure/firebase/demoEnvironment";

describe("emulator-only environment", () => {
  const emulator = {
    VITE_FIREBASE_MODE: "emulator",
    VITE_FIREBASE_PROJECT_ID: "demo-redhawks-golf",
  };

  it("accepts the reserved demo project with explicit emulator mode", () => {
    expect(parseDemoEnvironment(emulator).success).toBe(true);
  });

  it.each([
    {},
    { ...emulator, VITE_FIREBASE_MODE: "production" },
    { ...emulator, VITE_FIREBASE_PROJECT_ID: "redhawks-golf" },
    { ...emulator, VITE_FIREBASE_PROJECT_ID: "demo-another-project" },
  ])("rejects missing or non-demo configuration %#", (environment) => {
    expect(parseDemoEnvironment(environment).success).toBe(false);
  });
});
