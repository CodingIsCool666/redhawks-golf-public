import { expect, it } from "vitest";
import type { DrillAssignment } from "../../src/domain/golf/drillAssignment";
import {
  bestDrillSession,
  chronologicalDrillSessions,
  drillAssignmentProgress,
  meetsDrillTarget,
  teamDrillAssignmentProgress,
} from "../../src/domain/golf/drillProgress";
import type { DrillResult } from "../../src/domain/golf/drillResult";

const dueDate = "2026-11-15";
const terms: DrillAssignment = {
  id: "a1",
  title: "Putting drill",
  status: "active",
  releaseNumber: 1,
  seasonId: "fall",
  drillId: "drill-1",
  versionId: "drill-1-v1",
  startsOn: "2026-11-01",
  dueOn: dueDate,
  requiredSessions: 2,
  targetSuccesses: 8,
  targetStrokes: null,
  schemaVersion: 1,
  createdAt: 0,
  updatedAt: 0,
  createdBy: "coach",
  protocol: {
    schemaVersion: 1,
    versionNumber: 1,
    drillId: "drill-1",
    title: "Putting drill",
    category: "putting",
    setup: "Mark the starting spot.",
    instructions: "Try ten putts.",
    measurementType: "successCount",
    attemptsRequired: 10,
    targetSuccesses: 8,
    targetStrokes: null,
    estimatedMinutes: null,
    createdAt: 0,
    createdBy: "coach",
  },
};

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
