import { expect, it, vi } from "vitest";
import type { AssignedRound, EventStatus } from "../../src/domain/golf/event";
import {
  daysUntilRound,
  readUpcomingRound,
} from "../../src/features/practice/upcomingRound";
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

it("finds the earliest assigned open round and skips a cancelled event", async () => {
  const past = fixture("2026-12-09");
  const cancelled = fixture("2026-12-10", "cancelled");
  const first = fixture("2026-12-11");
  const later = fixture("2026-12-20");
  const official = {
    listPlayerSlots: vi.fn().mockResolvedValue({
      records: [later.slot, first.slot, cancelled.slot, past.slot],
      nextCursor: { playedOn: past.slot.playedOn, id: past.slot.id },
      invalidCount: 0,
    }),
    getAssignedRound: vi
      .fn()
      .mockResolvedValueOnce(cancelled)
      .mockResolvedValueOnce(first),
  };
  await expect(
    readUpcomingRound(official, player, fixtureSeason, today),
  ).resolves.toEqual({
    status: "scheduled",
    round: first,
  });
  expect(official.listPlayerSlots).toHaveBeenCalledWith(
    player,
    fixtureSeason,
    null,
  );
  expect(official.getAssignedRound.mock.calls).toEqual([
    [player, cancelled.slot.id],
    [player, first.slot.id],
  ]);
});

it("withholds an upcoming date when the page leaves today's assignments unreviewed", async () => {
  const round = fixture(today);
  const official = {
    listPlayerSlots: vi.fn().mockResolvedValue({
      records: [round.slot],
      nextCursor: { playedOn: today, id: round.slot.id },
      invalidCount: 0,
    }),
    getAssignedRound: vi.fn(),
  };
  await expect(
    readUpcomingRound(official, player, fixtureSeason, today),
  ).resolves.toEqual({ status: "review" });
  expect(official.getAssignedRound).not.toHaveBeenCalled();
});

it("keeps incomplete reads separate from an empty schedule", async () => {
  const round = fixture(today);
  const official = {
    listPlayerSlots: vi.fn().mockResolvedValue({
      records: [round.slot],
      nextCursor: null,
      invalidCount: 0,
    }),
    getAssignedRound: vi.fn().mockResolvedValue(null),
  };
  await expect(
    readUpcomingRound(official, player, fixtureSeason, today),
  ).resolves.toEqual({ status: "review" });
  official.getAssignedRound.mockResolvedValue({
    ...round,
    eventRound: { ...round.eventRound, status: "closed" },
  });
  await expect(
    readUpcomingRound(official, player, fixtureSeason, today),
  ).resolves.toEqual({ status: "empty" });
});
