import { describe, expect, it } from "vitest";
import {
  getDevicePreviewEndpoint,
  getFirebasePreviewEndpoint,
  parseDemoEnvironment,
  readFirebaseEnvironment,
} from "../../src/infrastructure/firebase/firebaseEnvironment";

describe("emulator-only environment", () => {
  const emulator = {
    VITE_FIREBASE_MODE: "emulator",
    VITE_FIREBASE_PROJECT_ID: "demo-redhawks-golf",
  } as const;

  it("accepts the reserved demo project with explicit emulator mode", () => {
    expect(parseDemoEnvironment(emulator).success).toBe(true);
    expect(readFirebaseEnvironment("emulator", emulator)).toEqual(emulator);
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

describe("hosted environment", () => {
  const hosted = {
    VITE_FIREBASE_MODE: "hosted",
    VITE_FIREBASE_PROJECT_ID: "redhawks-test",
    VITE_FIREBASE_API_KEY: "public-test-key",
    VITE_FIREBASE_APP_ID: "1:123:web:abc",
    VITE_FIREBASE_AUTH_DOMAIN: "redhawks-test.firebaseapp.com",
    VITE_FIREBASE_APP_ORIGIN: "https://golf.example.test",
  } as const;

  it.each(["https://golf.example.test", "http://127.0.0.1:4185"])(
    "accepts the explicit hosted origin %s",
    (origin) => {
      const environment = { ...hosted, VITE_FIREBASE_APP_ORIGIN: origin };
      expect(readFirebaseEnvironment("hosted", environment)).toEqual(
        environment,
      );
    },
  );

  it("checks the exact origin before either route can start", () => {
    const origin = "http://127.0.0.1:4185";
    const environment = { ...hosted, VITE_FIREBASE_APP_ORIGIN: origin };
    expect(getFirebasePreviewEndpoint(environment, origin)).toBeNull();
    expect(() =>
      getFirebasePreviewEndpoint(environment, "http://127.0.0.1:4186"),
    ).toThrow();
    expect(() => getFirebasePreviewEndpoint(environment, undefined)).toThrow();
  });

  it("requires the build mode and Firebase mode to match", () => {
    expect(readFirebaseEnvironment("emulator", hosted)).toBeNull();
    expect(readFirebaseEnvironment("production", hosted)).toBeNull();
    expect(
      readFirebaseEnvironment("hosted", {
        VITE_FIREBASE_MODE: "emulator",
        VITE_FIREBASE_PROJECT_ID: "demo-redhawks-golf",
      }),
    ).toBeNull();
  });

  it.each([
    {},
    { ...hosted, VITE_FIREBASE_PROJECT_ID: "demo-redhawks-golf" },
    { ...hosted, VITE_FIREBASE_PROJECT_ID: "Bad Project" },
    { ...hosted, VITE_FIREBASE_API_KEY: "" },
    { ...hosted, VITE_FIREBASE_APP_ID: undefined },
    { ...hosted, VITE_FIREBASE_AUTH_DOMAIN: "https://golf.example.test" },
    {
      ...hosted,
      VITE_FIREBASE_DEVICE_PREVIEW_ORIGIN: "https://192.168.1.10:8444",
    },
  ])(
    "rejects missing, malformed or mixed hosted settings %#",
    (environment) => {
      expect(readFirebaseEnvironment("hosted", environment)).toBeNull();
    },
  );

  it.each([
    "https://golf.example.test/",
    "https://golf.example.test/login",
    "https://golf.example.test?other=1",
    "https://user@golf.example.test",
    "http://golf.example.test",
    "http://192.168.1.10:4185",
    "http://127.0.0.1",
  ])("rejects an ineligible hosted origin %s", (origin) => {
    expect(
      readFirebaseEnvironment("hosted", {
        ...hosted,
        VITE_FIREBASE_APP_ORIGIN: origin,
      }),
    ).toBeNull();
  });
});
