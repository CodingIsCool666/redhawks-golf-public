import { describe, expect, it } from "vitest";
import {
  getDevicePreviewEndpoint,
  parseDemoEnvironment,
} from "../../src/infrastructure/firebase/demoEnvironment";

describe("emulator-only environment", () => {
  const emulator = {
    VITE_FIREBASE_MODE: "emulator",
    VITE_FIREBASE_PROJECT_ID: "demo-redhawks-golf",
  } as const;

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

  it("requires the exact configured preview address on the local network", () => {
    const origin = "https://192.168.1.10:8444";
    const parsed = parseDemoEnvironment({
      ...emulator,
      VITE_FIREBASE_DEVICE_PREVIEW_ORIGIN: origin,
    });
    if (!parsed.success) throw parsed.error;

    expect(getDevicePreviewEndpoint(emulator, origin)).toBeNull();
    expect(getDevicePreviewEndpoint(parsed.data, origin)).toEqual({
      origin,
      host: "192.168.1.10:8444",
    });
    expect(() => getDevicePreviewEndpoint(parsed.data, undefined)).toThrow();
    expect(() =>
      getDevicePreviewEndpoint(parsed.data, "https://192.168.1.10:8445"),
    ).toThrow();
  });

  it.each([
    "device-preview",
    "http://192.168.1.10:8444",
    "https://192.168.1.10:8444/redirect",
    "https://10.example.test:8444",
    "https://192.168.1.10",
    "https://127.0.0.1:8444",
    "https://203.0.113.8:8444",
  ])("rejects an ineligible device origin %s", (origin) => {
    expect(
      parseDemoEnvironment({
        ...emulator,
        VITE_FIREBASE_DEVICE_PREVIEW_ORIGIN: origin,
      }).success,
    ).toBe(false);
  });
});
