import { expect, it } from "vitest";
import { dueDate, terms } from "../fixtures/drills";
import {
  bestDrillSession,
  chronologicalDrillSessions,
  drillAssignmentProgress,
  meetsDrillTarget,
  teamDrillAssignmentProgress,
} from "../../src/domain/golf/drillProgress";
import type { DrillResult } from "../../src/domain/golf/drillResult";
import {
  practiceWeek,
  planAssignments,
  playerPlanLine,
  planSummary,
  coachPlanLines,
} from "../../src/domain/golf/practicePlan";
import { localGolfDate } from "../../src/domain/golf/values";

function success(
  id: string,
  successes: number,
  performedOn: string,
): Extract<DrillResult, { measurementType: "successCount" }> {
  return {
    id,
    playerId: "player-1",
    seasonId: terms.seasonId,
    drillId: terms.drillId,
    versionId: terms.versionId,
    assignmentId: terms.id,
    drillTitle: terms.title,
    performedOn,
    recordState: "active",
    measurementType: "successCount",
    attempts: 10,
    successes,
    strokes: null,
    notes: null,
    revision: 1,
    schemaVersion: 1,
    createdAt: 1,
    updatedAt: 1,
    createdBy: "player-1",
  };
}

it("rolls the team week over on Monday, including DST and year boundaries", () => {
  const sunday = localGolfDate(
    new Date("2026-11-02T05:59:00Z"),
    "America/Chicago",
  );
  expect(practiceWeek(sunday)).toEqual({
    monday: "2026-10-26",
    sunday: "2026-11-01",
    today: "2026-11-01",
  });
  expect(
    practiceWeek(
      localGolfDate(new Date("2026-11-02T06:00:00Z"), "America/Chicago"),
    ).monday,
  ).toBe("2026-11-02");
  expect(practiceWeek("2027-01-01")).toMatchObject({
    monday: "2026-12-28",
    sunday: "2027-01-03",
  });
});

it("puts open deadlines before ongoing and late work, with no future or withdrawn drills", () => {
  const week = practiceWeek("2026-11-12");
  const rows = planAssignments(
    [
      { ...terms, id: "future", startsOn: "2026-11-13" },
      { ...terms, id: "old", dueOn: "2026-11-08" },
      { ...terms, id: "late", dueOn: "2026-11-09" },
      { ...terms, id: "cancelled", status: "cancelled" },
      { ...terms, id: "closed", status: "closed" },
      { ...terms, id: "open", dueOn: null },
      terms,
      { ...terms, id: "today", dueOn: week.today },
    ],
    week,
  );
  expect(rows.map((item) => item.id)).toEqual([
    "today",
    terms.id,
    "open",
    "late",
  ]);
});

it("caps credit by drill, preserves earlier work and separates this week's activity, hits and best", () => {
  const week = practiceWeek("2026-11-15");
  const assigned = { ...terms, dueOn: "2026-11-13" };
  const optional = { ...terms, id: "a2", targetSuccesses: null };
  const older = success("prior", 10, "2026-11-08");
  const late = success("late", 8, "2026-11-14");
  const scores = [
    older,
    success("first", 0, "2026-11-09"),
    success("extra", 9, "2026-11-11"),
    late,
    late,
    { ...success("free", 10, "2026-11-15"), assignmentId: null },
    { ...success("other", 7, "2026-11-10"), assignmentId: optional.id },
  ];
  const first = playerPlanLine(
    assigned,
    scores,
    "player-1",
    terms.startsOn,
    week,
  );
  const second = playerPlanLine(
    optional,
    scores,
    "player-1",
    terms.startsOn,
    week,
  );
  if (!first || !second) throw new Error("Expected complete season reads");
  expect(first.best?.id).toBe("free");
  expect(first.weekly.map((session) => session.id)).toEqual([
    "late",
    "extra",
    "first",
  ]);
  expect(planSummary([first, second])).toEqual({
    credit: 3,
    required: 4,
    logged: 4,
    late: 1,
    hits: 2,
    targeted: 3,
    complete: false,
  });
  expect(planSummary([]).complete).toBe(false);
  expect(
    playerPlanLine(terms, scores, "someone-else", terms.startsOn, week),
  ).toBeNull();
  expect(
    playerPlanLine(
      terms,
      [{ ...older, versionId: "other" }],
      "player-1",
      terms.startsOn,
      week,
    ),
  ).toBeNull();
});

it("matches coach and player credit, excludes inactive players and withholds invalid reviews", () => {
  const week = practiceWeek(dueDate);
  const link = {
    playerId: "player-1",
    status: "active",
    versionId: terms.versionId,
    seasonId: terms.seasonId,
    releaseNumber: terms.releaseNumber,
    assignmentId: terms.id,
    schemaVersion: 1,
    assignedAt: 1,
  } as const;
  const entries = new Map([
    ["player-1", { active: true }],
    ["removed", { active: false }],
    ["cancelled", { active: true }],
  ]);
  const scores = [
    success("prior", 3, "2026-11-08"),
    success("today", 8, dueDate),
  ];
  const coach = coachPlanLines(
    terms,
    [
      link,
      { ...link, playerId: "removed" },
      { ...link, playerId: "cancelled", status: "cancelled" },
    ],
    entries,
    scores,
    week,
  );
  const personal = playerPlanLine(
    terms,
    scores,
    "player-1",
    terms.startsOn,
    week,
  );
  expect(coach?.size).toBe(1);
  expect(coach?.get("player-1")?.complete).toBe(true);
  expect(planSummary([...(coach?.values() ?? [])])).toEqual(
    planSummary(personal ? [personal] : []),
  );
  expect(coachPlanLines(terms, [link, link], entries, scores, week)).toBeNull();
  expect(coachPlanLines(terms, [link], new Map(), scores, week)).toBeNull();
  expect(
    coachPlanLines(
      terms,
      [{ ...link, releaseNumber: 2 }],
      entries,
      scores,
      week,
    ),
  ).toBeNull();
  expect(
    coachPlanLines(
      terms,
      [link],
      entries,
      [{ ...scores[0]!, assignmentId: null }],
      week,
    ),
  ).toBeNull();
});

it("keeps distinct same-day sessions and counts deadlines separately from targets", () => {
  const start = success("start", 0, terms.startsOn);
  const first = success("first", 6, dueDate);
  const second = { ...success("second", 9, dueDate), createdAt: 2 };
  const late = success("late", 8, "2026-11-16");
  const voluntary = {
    ...success("voluntary", 10, "2026-11-13"),
    assignmentId: null,
  };
  const series = {
    ...terms.protocol,
    seasonId: terms.seasonId,
    versionId: terms.versionId,
  };
  const { sessions, invalidCount } = chronologicalDrillSessions(
    [first, start, second, late, voluntary, first],
    series,
    { from: "2026-10-01", through: "2026-11-20" },
  );
  expect(invalidCount).toBe(0);
  expect(sessions.map((record) => record.id)).toEqual([
    "late",
    "second",
    "first",
    "voluntary",
    "start",
  ]);
  expect(bestDrillSession(sessions)?.id).toBe("voluntary");
  expect(drillAssignmentProgress(terms, sessions)).toMatchObject({
    onTime: 3,
    late: 1,
    targetHits: 2,
    completionPercent: 100,
    complete: true,
  });
  expect(drillAssignmentProgress(terms, [late])).toMatchObject({
    onTime: 0,
    late: 1,
    targetHits: 1,
    completionPercent: 0,
    complete: false,
  });
  expect(
    drillAssignmentProgress({ ...terms, dueOn: null, targetSuccesses: 0 }, [
      start,
      late,
    ]),
  ).toMatchObject({
    onTime: 2,
    late: 0,
    targetHits: 2,
  });
});

it("flags an unexpected version, conflicting ID, played date or fixed attempts", () => {
  const base = success("base", 2, "2026-11-12");
  const series = {
    ...terms.protocol,
    seasonId: terms.seasonId,
    versionId: terms.versionId,
  };
  const records = [
    base,
    { ...base, successes: 3 },
    { ...base, id: "version", versionId: "drill-1-v2" },
    { ...base, id: "attempts", attempts: 12 },
    { ...base, id: "later", performedOn: "2026-11-21" },
    { ...base, id: "valid" },
  ];
  expect(
    chronologicalDrillSessions(records, series, { through: "2026-11-20" }),
  ).toEqual({
    sessions: [records.at(-1)],
    invalidCount: 4,
  });
});

it("uses fewer strokes as better and resolves equal scores by date and ID", () => {
  const score = (
    id: string,
    strokes: number,
    performedOn: string,
  ): DrillResult => ({
    ...success(id, 0, performedOn),
    measurementType: "strokeCount",
    attempts: null,
    successes: null,
    strokes,
  });
  const total = score("b", 15, "2026-11-10");
  const strokes = [
    score("a", 15, "2026-11-10"),
    score("c", 17, "2026-11-11"),
    total,
    score("d", 15, "2026-11-09"),
  ];
  expect(bestDrillSession(strokes)).toEqual(total);
  expect(
    meetsDrillTarget(total, { targetSuccesses: null, targetStrokes: 15 }),
  ).toBe(true);
  expect(
    meetsDrillTarget(total, { targetSuccesses: null, targetStrokes: 14 }),
  ).toBe(false);
  expect(
    meetsDrillTarget(total, { targetSuccesses: null, targetStrokes: null }),
  ).toBeNull();
  expect(bestDrillSession([])).toBeNull();
});

it("keeps cancelled history outside the active denominator and flags orphan results", () => {
  const sameDay = success("first", 0, "2026-11-12");
  const participants = [
    { playerId: "player-1", eligible: true },
    { playerId: "player-2", eligible: false },
    { playerId: "player-3", eligible: true },
  ];
  const progress = teamDrillAssignmentProgress(terms, participants, [
    sameDay,
    { ...sameDay, id: "second" },
    { ...sameDay, id: "third", playerId: "player-2" },
    { ...sameDay, id: "orphan", playerId: "player-4" },
  ]);
  expect(progress).toMatchObject({ active: 2, complete: 1, invalidCount: 1 });
  expect(progress.rows.get("player-2")?.onTime).toBe(1);
  expect(progress.rows.get("player-3")?.sessions).toEqual([]);
});
