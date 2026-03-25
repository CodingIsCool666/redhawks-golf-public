import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { AppUpdates } from "../../src/app/AppUpdateNotice";
import { useDraftUpdateGuard } from "../../src/app/draftUpdateGuard";

const updateWorker = vi.fn<() => Promise<void>>();
const controls = {
  needsRefresh: true,
  applyUpdate: updateWorker,
  dismissUpdate: vi.fn(),
};

function Draft({ saving }: { saving: boolean }) {
  useDraftUpdateGuard(saving);
  return null;
}

beforeEach(() => {
  updateWorker.mockReset();
  updateWorker.mockResolvedValue(undefined);
});

it("waits for the draft save before asking the service worker to reload", () => {
  const { rerender } = render(
    <AppUpdates {...controls}>
      <Draft saving />
    </AppUpdates>,
  );
  const update = screen.getByRole("button", { name: "Update" });
  expect(update).toBeDisabled();
  expect(screen.getByRole("status")).toHaveTextContent(
    "Finish saving the scorecard",
  );
  fireEvent.click(update);
  expect(updateWorker).not.toHaveBeenCalled();

  rerender(
    <AppUpdates {...controls}>
      <Draft saving={false} />
    </AppUpdates>,
  );
  expect(update).toBeEnabled();
  fireEvent.click(update);
  expect(updateWorker).toHaveBeenCalledTimes(1);
  expect(update).toBeDisabled();
});

it("offers another attempt when the service worker rejects the update", async () => {
  updateWorker.mockRejectedValueOnce(new Error("Update unavailable"));
  render(<AppUpdates {...controls}>Scorecard saved</AppUpdates>);
  const update = screen.getByRole("button", { name: "Update" });
  fireEvent.click(update);
  expect(
    await screen.findByText("The update failed. You can try again."),
  ).toBeVisible();
  expect(update).toBeEnabled();
});
