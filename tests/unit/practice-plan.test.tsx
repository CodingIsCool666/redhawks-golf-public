import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import type { DrillAssignments } from "../../src/application/golf/assignments";
import type { DrillResults } from "../../src/application/golf/drillResults";
import { PlayerPlanPanel } from "../../src/features/drills/PlayerPlanPanel";
import { usePlayerPlan } from "../../src/features/drills/usePlayerPlan";
import { terms } from "../fixtures/drills";

vi.mock("../../src/features/useTeamDate", () => ({
  useTeamDate: () => "2026-11-12",
}));

function renderPlan(count: number, readProgress: DrillResults["readProgress"]) {
  const assignments = Array.from({ length: count }, (_, index) => ({
    ...terms,
    id: "assignment-" + index,
    releaseNumber: index + 1,
  }));
  const links = assignments.map(
    ({ id, seasonId, versionId, releaseNumber }) =>
      ({
        schemaVersion: 1,
        assignmentId: id,
        playerId: "player",
        seasonId,
        versionId,
        releaseNumber,
        assignedAt: 1,
        status: "active",
      }) as const,
  );
  const repository: DrillAssignments = {
    listPlayerLinks: async () => ({
      records: links,
      invalidCount: 0,
      nextCursor: null,
    }),
    getAssignment: async (id) =>
      assignments.find((item) => item.id === id) ?? null,
    getPlayerLink: vi.fn(),
    listAssignments: vi.fn(),
    listMembers: vi.fn(),
    getPreparation: vi.fn(),
    beginPreparation: vi.fn(),
    advancePreparation: vi.fn(),
    discardPreparation: vi.fn(),
    setAssignmentStatus: vi.fn(),
    cancelMember: vi.fn(),
  };
  const results: DrillResults = {
    readProgress,
    getResult: vi.fn(),
    listPlayerResults: vi.fn(),
    hasSameDaySession: vi.fn(),
    saveResult: vi.fn(),
    removeResult: vi.fn(),
  };
  function HomePlan() {
    const plan = usePlayerPlan(
      {
        uid: "player",
        seasonId: terms.seasonId,
        timeZone: "America/Chicago",
        results,
        assignments: repository,
        season: {
          schemaVersion: 1,
          createdAt: 0,
          updatedAt: 0,
          createdBy: "coach",
          name: "Fall",
          startsOn: "2026-09-01",
          endsOn: "2026-12-18",
          status: "active",
        },
      },
      "home",
    );
    return <PlayerPlanPanel plan={plan} home />;
  }
  render(
    <MemoryRouter>
      <QueryClientProvider
        client={
          new QueryClient({
            defaultOptions: { queries: { retry: false, gcTime: 0 } },
          })
        }
      >
        <HomePlan />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  expect(screen.getByRole("status")).toHaveTextContent(
    "Checking your practice plan",
  );
  expect(screen.queryByRole("progressbar")).toBeNull();
}

const empty = { records: [], invalidCount: 0, truncated: false };

it("leaves Home clear when there are no assignments and skips progress reads", async () => {
  const read = vi.fn<DrillResults["readProgress"]>();
  renderPlan(0, read);
  await waitFor(() => expect(screen.queryByRole("region")).toBeNull());
  expect(read).not.toHaveBeenCalled();
});

it("retries an unavailable version once for all its drills and never treats missing data as zero", async () => {
  const read = vi
    .fn<DrillResults["readProgress"]>()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue(empty);
  renderPlan(2, read);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "couldn’t be loaded",
  );
  expect(screen.queryByRole("progressbar")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("progressbar")).toHaveAttribute(
    "aria-valuetext",
    "0 of 4",
  );
  expect(read).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenCalledWith("fall", {
    playerId: "player",
    versionId: terms.versionId,
  });
});

it("keeps verified drills accessible while a longer plan still needs Practice", async () => {
  renderPlan(4, async () => empty);
  expect(
    await screen.findByText("Open Practice for the full plan."),
  ).toBeVisible();
  expect(screen.getAllByRole("link", { name: /Putting drill/ })).toHaveLength(
    3,
  );
  expect(screen.queryByRole("progressbar")).toBeNull();
});

it("withholds best scores and credit when the result history is incomplete", async () => {
  renderPlan(1, async () => ({ ...empty, truncated: true }));
  expect(await screen.findByRole("alert")).toHaveTextContent("need review");
  expect(screen.queryByRole("link", { name: /Putting drill/ })).toBeNull();
  expect(screen.queryByRole("progressbar")).toBeNull();
});
