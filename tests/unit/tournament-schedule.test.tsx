import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import {
  scheduleGroups,
  type ScheduleItem,
} from "../../src/domain/golf/schedule";
import { ScheduleView } from "../../src/features/events/ScheduleView";

const today = "2026-12-31";
function tournament(
  name: string,
  changes: Partial<ScheduleItem> = {},
): ScheduleItem {
  return {
    id: name,
    eventId: "tournament-id",
    name,
    date: "2027-01-01",
    course: "Oak Valley",
    holes: 18,
    status: "open",
    sequence: 1,
    selected: true,
    scorecardId: null,
    finished: false,
    players: [
      { name: "Sample teammate", self: false },
      { name: "Sample player", self: true },
    ],
    ...changes,
  };
}
const earlier = tournament("Winter Cup", {
  selected: false,
  date: today,
  players: [{ name: "Other player", self: false }],
});
const next = tournament("New Year Open");
const props = {
  home: false,
  seasonName: "Winter",
  today,
  items: [next, earlier],
  state: "ready" as const,
};

describe("Tournament schedule", () => {
  it("links a coach to the correct round or the undated event without offering a personal filter", () => {
    const undated = tournament("Spring Open", {
      date: null,
      sequence: null,
      selected: false,
      players: [],
      eventId: "undated",
    });
    render(
      <MemoryRouter>
        <ScheduleView
          {...props}
          coach
          items={[{ ...earlier, id: "round-two" }, undated]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: /Manage lineup/ })).toHaveAttribute(
      "href",
      "/coach/events/tournament-id/rounds/round-two/entries",
    );
    expect(screen.getByRole("link", { name: /View event/ })).toHaveAttribute(
      "href",
      "/coach/events/undated",
    );
    expect(screen.queryByRole("button", { name: "My tournaments" })).toBeNull();
    expect(screen.getByText("Winter Cup")).toBeVisible();
  });

  it("picks the next playable date, including today, independently of another player's dates", () => {
    const first = tournament("First round", { date: today });
    const done = tournament("Finished", { finished: true, date: today });
    const waiting = tournament("Pending", {
      date: null,
      course: null,
      sequence: null,
      holes: null,
      selected: false,
    });
    const cancelled = tournament("Cancelled", {
      status: "cancelled",
      date: today,
    });
    const closed = tournament("Closed", { status: "closed" });
    const old = tournament("Yesterday", { date: "2026-12-30" });
    const second = tournament(next.name, { id: "second", sequence: 2 });
    const list = [waiting, second, done, closed, earlier, next, cancelled, old];
    const groups = scheduleGroups(list, today);
    expect(groups.upcoming).toEqual([earlier, next, second, waiting]);
    expect(groups.past).toEqual(
      expect.arrayContaining([done, closed, cancelled, old]),
    );
    expect(groups.next).toBe(next);
    expect(scheduleGroups([...list, first], today).next).toBe(first);
    expect(
      scheduleGroups([earlier, waiting, done, closed, cancelled, old], today)
        .next,
    ).toBeUndefined();
  });
  it("shows my countdown over New Year and keeps the team's earlier tournament in view", () => {
    render(
      <MemoryRouter>
        <ScheduleView {...props} home />
      </MemoryRouter>,
    );
    const card = within(
      screen.getByRole("region", { name: "Next assigned round" }),
    );
    expect(card.getByRole("link", { name: /New Year Open/ })).toHaveAttribute(
      "href",
      "/player/schedule",
    );
    expect(card.getByText("1")).toBeVisible();
    expect(card.getByText("day")).toBeVisible();
    expect(card.getByText(/Sample player \(you\)/)).toBeVisible();
    expect(card.queryByText("Winter Cup")).toBeNull();
    expect(screen.getByText("Winter Cup")).toBeVisible();
  });
  it("filters by assignment and keeps the player's own scorecard accessible", () => {
    render(
      <MemoryRouter>
        <ScheduleView
          {...props}
          items={[earlier, { ...next, scorecardId: "score-1" }]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("Winter Cup")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "My tournaments" }));
    expect(screen.queryByText("Winter Cup")).toBeNull();
    expect(screen.getByText("Playing")).toBeVisible();
    expect(screen.getByRole("link", { name: /My scorecard/ })).toHaveAttribute(
      "href",
      "/player/rounds/score-1",
    );
  });
  it("makes an empty personal schedule reversible without claiming selection", () => {
    render(
      <MemoryRouter>
        <ScheduleView {...props} items={[earlier]} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "My tournaments" }));
    expect(screen.getByRole("status")).toHaveTextContent(
      /haven’t been selected/,
    );
    fireEvent.click(screen.getByRole("button", { name: "Show team schedule" }));
    expect(screen.getByText("Winter Cup")).toBeVisible();
    expect(screen.queryByText("Playing")).toBeNull();
  });
  it("does not claim a countdown on incomplete, unavailable, loading or empty schedules", () => {
    const refresh = vi.fn();
    const { rerender } = render(
      <MemoryRouter>
        <ScheduleView {...props} home incomplete />
      </MemoryRouter>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(/incomplete/);
    expect(screen.queryByRole("link", { name: /New Year Open/ })).toBeNull();
    for (const state of ["error", "offline"] as const) {
      rerender(
        <MemoryRouter>
          <ScheduleView {...props} home state={state} refresh={refresh} />
        </MemoryRouter>,
      );
      expect(screen.queryByText("New Year Open")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    }
    expect(refresh).toHaveBeenCalledTimes(2);
    rerender(
      <MemoryRouter>
        <ScheduleView {...props} state="loading" />
      </MemoryRouter>,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "Checking the schedule",
    );
    rerender(
      <MemoryRouter>
        <ScheduleView {...props} items={[]} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("status")).toHaveTextContent(/hasn’t scheduled/);
  });
});
