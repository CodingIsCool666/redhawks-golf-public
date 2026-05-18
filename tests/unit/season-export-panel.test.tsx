import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type {
  PreparedExport,
  SeasonExportService,
} from "../../src/application/golf/seasonExport";
import { SeasonExportPanel } from "../../src/features/identity/SeasonExportPanel";

const file = {
  fileName: "redhawks-fixture-my-rounds.csv",
  mimeType: "text/csv",
  content: "Round ID\r\nexample\r\n",
  recordCount: 1,
  skippedCount: 2,
} satisfies PreparedExport;

function renderPanel(service: SeasonExportService) {
  return render(
    <SeasonExportPanel
      uid="fixture-player"
      role="player"
      connected
      service={service}
    />,
  );
}

afterEach(() => vi.unstubAllGlobals());

it("offers a retry when seasons are unavailable and describes empty exports", async () => {
  const service = {
    seasons: vi
      .fn()
      .mockRejectedValueOnce(new Error("Fixture unavailable"))
      .mockResolvedValueOnce([{ id: "fixture", name: "Fall" }]),
    prepare: vi
      .fn()
      .mockResolvedValue({ ...file, recordCount: 0, skippedCount: 0 }),
  } satisfies SeasonExportService;
  renderPanel(service);
  expect(screen.getByRole("status")).toHaveTextContent("Loading seasons");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Seasons couldn’t be loaded",
  );
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByLabelText("Season");
  fireEvent.click(screen.getByRole("button", { name: "Prepare download" }));
  expect(await screen.findByText(/No saved records match/)).toBeVisible();
  expect(screen.queryByRole("link", { name: "Download CSV" })).toBeNull();
});

it("keeps skipped rows visible and releases the download when access closes", async () => {
  const revokeObjectURL = vi.fn();
  const createObjectURL = vi.fn().mockReturnValue("blob:fixture-download");
  vi.stubGlobal(
    "URL",
    Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }),
  );
  const service = {
    seasons: vi.fn().mockResolvedValue([{ id: "fixture", name: "Fall" }]),
    prepare: vi.fn().mockResolvedValue(file),
  } satisfies SeasonExportService;
  const view = renderPanel(service);
  await screen.findByLabelText("Season");
  fireEvent.click(screen.getByRole("button", { name: "Prepare download" }));
  expect(
    await screen.findByRole("link", { name: "Download CSV" }),
  ).toHaveAttribute("download", file.fileName);
  expect(screen.getByRole("status")).toHaveTextContent(
    "2 saved records need review and were skipped",
  );

  view.rerender(
    <SeasonExportPanel
      uid="fixture-player"
      role="player"
      connected={false}
      service={service}
    />,
  );
  expect(screen.getByRole("status")).toHaveTextContent("Reconnect to the team");
  expect(screen.queryByRole("link", { name: "Download CSV" })).toBeNull();
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:fixture-download");
});
