import { expect, it } from "vitest";
import {
  canChangeEventStatus,
  eventInputSchema,
  eventRoundEntriesSchema,
  eventRoundInputSchema,
  eventRoundSchema,
  eventSchema,
  expectedPlayerIdsSchema,
} from "../../src/domain/golf/event";
import { fixtureDate, fixtureSeason, fixtureSnapshot } from "../fixtures/golf";
import { coachResultInputSchema } from "../../src/domain/golf/round";

const audit = {
  schemaVersion: 1,
  createdAt: 1,
  updatedAt: 1,
  createdBy: "coach",
};
const event = {
  ...audit,
  seasonId: fixtureSeason,
  name: "Fall Invitational",
  type: "tournament",
  format: "individualStrokePlay",
  status: "open",
};
const round = {
  ...audit,
  eventId: "fall-invitational",
  seasonId: fixtureSeason,
  sequence: 1,
  playedOn: fixtureDate,
  courseSnapshot: fixtureSnapshot("back9"),
  setupLockedAt: null,
  status: "open",
};

it("limits event documents to safe stroke-play metadata", () => {
  expect(eventSchema.parse(event)).toEqual(event);
  expect(eventSchema.safeParse({ ...event, format: "scramble" }).success).toBe(
    false,
  );
  expect(
    eventSchema.safeParse({ ...event, expectedPlayerIds: ["player-a"] })
      .success,
  ).toBe(false);
  expect(
    eventInputSchema.safeParse({ name: "   ", type: "qualifier" }).success,
  ).toBe(false);
});

it("validates event dates, sequence and exact course snapshots", () => {
  expect(eventRoundSchema.parse(round).courseSnapshot.holeNumbers).toEqual([
    10, 11, 12, 13, 14, 15, 16, 17, 18,
  ]);
  expect(
    eventRoundSchema.safeParse({ ...round, eventId: "ambiguous_id" }).success,
  ).toBe(false);
  expect(
    eventRoundSchema.safeParse({ ...round, playedOn: "2026-09-31" }).success,
  ).toBe(false);
  expect(eventRoundSchema.safeParse({ ...round, sequence: 0 }).success).toBe(
    false,
  );
  expect(
    eventRoundInputSchema.safeParse({
      sequence: 2,
      playedOn: fixtureDate,
      tee: null,
    }).success,
  ).toBe(true);
});

it("requires reopening before changing between finished statuses", () => {
  expect(canChangeEventStatus("open", "closed")).toBe(true);
  expect(canChangeEventStatus("open", "cancelled")).toBe(true);
  expect(canChangeEventStatus("closed", "open")).toBe(true);
  expect(canChangeEventStatus("cancelled", "open")).toBe(true);
  expect(canChangeEventStatus("closed", "cancelled")).toBe(false);
  expect(canChangeEventStatus("open", "open")).toBe(false);
});

it("validates a bounded, unique entrant list with confirmation metadata", () => {
  expect(
    eventRoundEntriesSchema.safeParse({
      ...audit,
      expectedPlayerIds: ["player-1", "player_2"],
      confirmedAt: 1,
      confirmedBy: "coach",
    }).success,
  ).toBe(true);
  for (const entries of [
    [],
    ["one", "one"],
    ["one,two"],
    [1],
    Array.from({ length: 61 }, (_, index) => `player-${index}`),
  ]) {
    expect(expectedPlayerIdsSchema.safeParse(entries).success).toBe(false);
  }
});

it("requires a gross total for completion and keeps other posted outcomes scoreless", () => {
  expect(
    coachResultInputSchema.safeParse({ outcome: "completed", grossScore: 72 })
      .success,
  ).toBe(true);
  expect(
    coachResultInputSchema.safeParse({ outcome: "completed", grossScore: null })
      .success,
  ).toBe(false);
  expect(
    coachResultInputSchema.safeParse({ outcome: "pending", grossScore: null })
      .success,
  ).toBe(false);
  for (const outcome of ["dns", "wd", "dq", "cancelled"]) {
    expect(
      coachResultInputSchema.safeParse({ outcome, grossScore: null }).success,
    ).toBe(true);
    expect(
      coachResultInputSchema.safeParse({ outcome, grossScore: 72 }).success,
    ).toBe(false);
  }
});
