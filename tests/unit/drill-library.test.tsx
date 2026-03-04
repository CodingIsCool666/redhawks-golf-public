import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import type { DrillLibrary } from "../../src/application/golf/drills";
import { CoachDrillLibrary } from "../../src/features/drills/CoachDrillLibrary";

const empty = { records: [], invalidCount: 0, nextCursor: null };

function showLibrary(overrides: Partial<DrillLibrary>) {
  const library: DrillLibrary = {
    getDrill: vi.fn(),
    getAvailableDrill: vi.fn(),
    getVersion: vi.fn(),
    listDrills: vi.fn(),
    listVersions: vi.fn(),
    saveVersion: vi.fn(),
    archiveDrill: vi.fn(),
    ...overrides,
  };
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CoachDrillLibrary uid="fictional-coach" library={library} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it("announces loading and retries an unavailable directory into an honest empty state", async () => {
  const listDrills = vi
    .fn<DrillLibrary["listDrills"]>()
    .mockRejectedValueOnce(new Error("Fixture connection failure"))
    .mockResolvedValue(empty);
  showLibrary({ listDrills });
  expect(screen.getByRole("status")).toHaveTextContent("Loading drills");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Drills couldn’t be loaded.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("No drills have been added.")).toBeVisible();
  expect(listDrills).toHaveBeenCalledTimes(2);
});

it("keeps valid directory rows visible and flags records that need review", async () => {
  showLibrary({
    listDrills: vi.fn().mockResolvedValue({
      ...empty,
      invalidCount: 1,
      records: [
        {
          id: "fictional-drill",
          title: "Practice ladder",
          category: "putting",
          active: true,
          currentVersionId: "unavailable-version",
          createdAt: 0,
          createdBy: "fictional-coach",
          updatedAt: 0,
          schemaVersion: 1,
        },
      ],
    }),
    getVersion: vi.fn().mockResolvedValue(null),
  });
  expect(
    await screen.findByRole("button", { name: /Practice ladder/ }),
  ).toBeVisible();
  expect(screen.getByText("Some drill records need review.")).toHaveAttribute(
    "role",
    "alert",
  );
  expect(
    await screen.findByText("The current version needs review."),
  ).toHaveAttribute("role", "alert");
  expect(
    screen.queryByRole("button", { name: "New version" }),
  ).not.toBeInTheDocument();
});
