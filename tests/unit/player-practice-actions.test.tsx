import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { LibrarySessionActions } from "../../src/features/drills/PlayerDrillDetails";
import { practiceQueryScope } from "../../src/features/drills/playerDrillWorkspace";
import {
  playerAssignmentPath,
  playerPracticePath,
} from "../../src/features/drills/playerDrillPaths";

const first = {
  assignment: {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    drillId: "wedge",
    status: "active",
    versionId: "wedge-v1",
  },
  link: { status: "active" },
};
const page = { records: [first], nextCursor: null, invalidCount: 0 };

function openLibrary(
  inbox: {
    records: (typeof first)[];
    nextCursor: number | null;
    invalidCount: number;
  },
  uid = "player-1",
  seasonId = "fall",
) {
  const client = new QueryClient();
  client.setQueryData(
    [...practiceQueryScope("player-1", "fall"), "assignments"],
    {
      pages: [inbox],
      pageParams: [null],
    },
  );
  const listPlayerLinks = vi.fn();
  const onLog = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <LibrarySessionActions
          uid={uid}
          seasonId={seasonId}
          drillId="wedge"
          logButton={null}
          onLog={onLog}
          assignments={{
            listPlayerLinks,
            getAssignment: vi.fn(),
            getPlayerLink: vi.fn(),
            listAssignments: vi.fn(),
            listMembers: vi.fn(),
            getPreparation: vi.fn(),
            beginPreparation: vi.fn(),
            advancePreparation: vi.fn(),
            discardPreparation: vi.fn(),
            setAssignmentStatus: vi.fn(),
            cancelMember: vi.fn(),
          }}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(listPlayerLinks).not.toHaveBeenCalled();
  return onLog;
}

it("opens a matching assignment through its own route and keeps the library session voluntary", () => {
  const onLog = openLibrary(page);
  expect(screen.getByRole("link", { name: "Open assignment" })).toHaveAttribute(
    "href",
    playerAssignmentPath(first.assignment.id),
  );
  expect(onLog).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole("button", { name: "Log voluntary session" }),
  );
  expect(onLog).toHaveBeenCalledTimes(1);
});

it.each([
  ["another player", page, "player-2", "fall"],
  ["another season", page, "player-1", "spring"],
  ["a partial list", { ...page, nextCursor: 11 }, "player-1", "fall"],
  ["an unreadable record", { ...page, invalidCount: 1 }, "player-1", "fall"],
] as const)(
  "offers the inbox without guessing from %s",
  (_, value, uid, seasonId) => {
    openLibrary(value, uid, seasonId);
    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      playerPracticePath,
    );
  },
);

it("keeps the player in control when several assignments use one drill", () => {
  openLibrary({
    ...page,
    records: [
      first,
      {
        ...first,
        assignment: {
          ...first.assignment,
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        },
      },
    ],
  });
  expect(
    screen.getByRole("link", { name: "Choose assignment" }),
  ).toHaveAttribute("href", playerPracticePath);
});

it("does not point a player to closed, cancelled or unrelated work", () => {
  openLibrary({
    ...page,
    records: [
      { ...first, assignment: { ...first.assignment, status: "closed" } },
      { ...first, link: { status: "cancelled" } },
      { ...first, assignment: { ...first.assignment, drillId: "putting" } },
    ],
  });
  expect(screen.queryByRole("link")).toBeNull();
  expect(
    screen.getByRole("button", { name: "Log voluntary session" }),
  ).toBeEnabled();
});
