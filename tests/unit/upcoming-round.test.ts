import { expect, it, vi } from "vitest";
import type { AssignedRound, EventStatus } from "../../src/domain/golf/event";
import { loadSchedule } from "../../src/application/golf/schedule";
import { daysUntilRound, scheduleGroups } from "../../src/domain/golf/schedule";
import { fixtureSeason, fixtureSnapshot } from "../fixtures/golf";

const player = "sample-player";
const today = "2026-12-10";

it("counts team calendar days through clock and year changes", () => {
  expect(daysUntilRound(today, today)).toBe(0);
  expect(daysUntilRound("2026-12-31", "2027-01-01")).toBe(1);
  expect(daysUntilRound("2026-03-07", "2026-03-09")).toBe(2);
  expect(daysUntilRound("2026-10-31", "2026-11-02")).toBe(2);
});

function fixture(
  playedOn: string,
  status: EventStatus = "open",
): AssignedRound {
  const eventId = "event-" + playedOn;
  const eventRoundId = "round-" + playedOn;
  const courseSnapshot = fixtureSnapshot();
  const audit = {
    schemaVersion: 1 as const,
    createdAt: 1,
    updatedAt: 1,
    createdBy: "sample-coach",
  };
  return {
    event: {
      ...audit,
      id: eventId,
      seasonId: fixtureSeason,
      name: "Fictional tournament",
      type: "tournament",
      format: "individualStrokePlay",
      status,
    },
    eventRound: {
      ...audit,
      id: eventRoundId,
      eventId,
      seasonId: fixtureSeason,
      sequence: 1,
      playedOn,
      courseSnapshot,
      setupLockedAt: 1,
      status: "open",
    },
    slot: {
      ...audit,
      id: eventRoundId + "-player",
      recordState: "active",
      playerId: player,
      kind: "tournament",
      seasonId: fixtureSeason,
      playedOn,
      courseSnapshot,
      eventId,
      eventRoundId,
      eventSequence: 1,
      groupAtPlay: null,
      lastCorrectionId: null,
      result: {
        outcome: "pending",
        grossScore: null,
        confirmedAt: null,
        confirmedBy: null,
        source: "coach",
        externalKey: null,
      },
      resultRevision: 0,
      resultUpdatedAt: 1,
      supplemental: {
        status: "absent",
        detail: { mode: "none" },
        detailRevision: 0,
        detailUpdatedAt: null,
        detailUpdatedBy: null,
      },
    },
  };
}

function pages(rounds: AssignedRound[]) {
  const events = {
    listTournaments: vi.fn().mockResolvedValue({
      records: rounds.map((r) => r.event),
      invalidCount: 0,
      nextCursor: null,
    }),
    listRounds: vi.fn().mockImplementation(async (id: string) => ({
      records: rounds.filter((r) => r.event.id === id).map((r) => r.eventRound),
      invalidCount: 0,
      nextCursor: null,
    })),
    getLineup: vi.fn().mockResolvedValue(null),
  };
  const official = {
    listOfficialRounds: vi.fn().mockResolvedValue({
      records: rounds.map((r) => r.slot),
      invalidCount: 0,
      nextCursor: null,
    }),
  };
  return { events, official };
}

it("lets a coach review the team calendar without requesting personal scorecards", async () => {
  const { events, official } = pages([fixture(today)]);
  events.getLineup.mockResolvedValue({
    schemaVersion: 1,
    updatedAt: 1,
    playerIds: [player],
    displayNames: ["Sample player"],
  });
  const { items } = await loadSchedule(events, official, fixtureSeason, null);
  expect(items[0]).toMatchObject({
    selected: false,
    scorecardId: null,
    players: [{ name: "Sample player", self: false }],
  });
  expect(official.listOfficialRounds).not.toHaveBeenCalled();
});

it("retains personal links to older confirmed rounds and skips cancellations", async () => {
  const past = fixture("2026-12-09");
  const cancelled = fixture(today, "cancelled");
  const first = fixture("2026-12-11");
  const later = fixture("2026-12-20");
  const { events, official } = pages([later, first, cancelled, past]);
  const { items, incomplete } = await loadSchedule(
    events,
    official,
    fixtureSeason,
    player,
  );
  expect(incomplete).toBe(false);
  expect(scheduleGroups(items, today).next).toMatchObject({
    id: first.eventRound.id,
    scorecardId: first.slot.id,
    players: [],
    selected: true,
  });
  expect(official.listOfficialRounds).toHaveBeenCalledWith(
    fixtureSeason,
    "tournament",
    player,
    null,
  );
});

it("checks the entire calendar and the player's paged scorecards before picking a date", async () => {
  const earlier = fixture(today);
  const later = fixture("2026-12-12");
  const { events, official } = pages([earlier]);
  events.listTournaments.mockResolvedValueOnce({
    records: [later.event],
    nextCursor: later.event.id,
    invalidCount: 0,
  });
  events.listRounds.mockResolvedValueOnce({
    records: [later.eventRound],
    nextCursor: null,
    invalidCount: 0,
  });
  const cursor = { playedOn: later.slot.playedOn, id: later.slot.id };
  official.listOfficialRounds.mockResolvedValueOnce({
    records: [later.slot],
    nextCursor: cursor,
    invalidCount: 0,
  });
  const { items, incomplete } = await loadSchedule(
    events,
    official,
    fixtureSeason,
    player,
  );
  expect(incomplete).toBe(false);
  expect(scheduleGroups(items, today).next?.id).toBe(earlier.eventRound.id);
  expect(events.listTournaments).toHaveBeenLastCalledWith(
    fixtureSeason,
    later.event.id,
  );
  expect(official.listOfficialRounds).toHaveBeenLastCalledWith(
    fixtureSeason,
    "tournament",
    player,
    cursor,
  );
});

it("flags incomplete pages and prevents wrong-owner scorecard links", async () => {
  const round = fixture(today);
  const { events, official } = pages([round]);
  events.listRounds.mockResolvedValueOnce({
    records: [],
    invalidCount: 1,
    nextCursor: null,
  });
  expect(await loadSchedule(events, official, fixtureSeason, player)).toEqual({
    items: [],
    incomplete: true,
  });
  const calendar = await loadSchedule(
    events,
    official,
    fixtureSeason,
    "different-player",
  );
  expect(calendar.incomplete).toBe(true);
  expect(calendar.items[0]).toMatchObject({
    selected: false,
    scorecardId: null,
  });
});

it("shows published names to an unselected teammate without matching by name", async () => {
  const { events, official } = pages([fixture(today)]);
  official.listOfficialRounds.mockResolvedValue({
    records: [],
    invalidCount: 0,
    nextCursor: null,
  });
  events.getLineup.mockResolvedValue({
    schemaVersion: 1,
    updatedAt: 1,
    playerIds: ["other"],
    displayNames: ["Sample player"],
  });
  const { items } = await loadSchedule(events, official, fixtureSeason, player);
  expect(items[0]).toMatchObject({
    selected: false,
    scorecardId: null,
    players: [{ name: "Sample player", self: false }],
  });
  expect(scheduleGroups(items, today).next).toBeUndefined();
});
