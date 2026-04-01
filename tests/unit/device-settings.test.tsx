import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DeviceSettings } from "../../src/features/identity/DeviceSettings";

afterEach(() => vi.unstubAllGlobals());

it("reports offline readiness after a service worker controls the current page", () => {
  const workers = Object.assign(new EventTarget(), {
    controller: null as object | null,
  });
  vi.stubGlobal("navigator", { serviceWorker: workers, onLine: true });
  render(<DeviceSettings role="player" />);

  const status = screen.getByRole("status");
  expect(status).toHaveTextContent("Offline setup pending");
  act(() => {
    workers.controller = {};
    workers.dispatchEvent(new Event("controllerchange"));
  });
  expect(status).toHaveTextContent("App files ready for offline use.");
});

it("reports when the browser lacks service workers", () => {
  vi.stubGlobal("navigator", {});
  render(<DeviceSettings role="player" />);
  expect(screen.getByRole("status")).toHaveTextContent(
    "Offline setup is unavailable in this browser.",
  );
});
