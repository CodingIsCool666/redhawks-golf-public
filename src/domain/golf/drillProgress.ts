import type { DrillVersion } from "./drill";
import type { DrillAssignment } from "./drillAssignment";
import type { DrillResult } from "./drillResult";
import { sameGolfPayload } from "./values";

type DrillTarget = Pick<DrillVersion, "targetSuccesses" | "targetStrokes">;
export type DrillSeries = Pick<
  DrillVersion,
  "drillId" | "title" | "measurementType" | "attemptsRequired"
> & { seasonId: string; versionId: string };

type SessionDates = { from?: string; through: string };

function newestFirst(a: DrillResult, b: DrillResult) {
  return (
    b.performedOn.localeCompare(a.performedOn) ||
    b.createdAt - a.createdAt ||
    b.id.localeCompare(a.id)
  );
}

export function chronologicalDrillSessions(
  records: readonly DrillResult[],
  series: DrillSeries,
  dates: SessionDates,
) {
  const byId = new Map<string, DrillResult>();
  const invalidIds = new Set<string>();
  for (const record of records) {
    const sameId = byId.get(record.id);
    if (
      record.seasonId !== series.seasonId ||
      record.drillId !== series.drillId ||
      record.versionId !== series.versionId ||
      record.drillTitle !== series.title ||
      record.measurementType !== series.measurementType ||
      record.attempts !== series.attemptsRequired ||
      (dates.from !== undefined && record.performedOn < dates.from) ||
      record.performedOn > dates.through ||
      (sameId && !sameGolfPayload(sameId, record))
    ) {
      invalidIds.add(record.id);
    } else {
      byId.set(record.id, record);
    }
  }
  const sessions = [...byId.values()]
    .filter((record) => !invalidIds.has(record.id))
    .sort(newestFirst);
  return { sessions, invalidCount: invalidIds.size };
}

export function meetsDrillTarget(result: DrillResult, target: DrillTarget) {
  if (result.measurementType === "successCount") {
    if (target.targetSuccesses === null) return null;
    return result.successes >= target.targetSuccesses;
  }
  if (target.targetStrokes === null) return null;
  return result.strokes <= target.targetStrokes;
}

export function bestDrillSession(sessions: readonly DrillResult[]) {
  function score(result: DrillResult) {
    return result.measurementType === "successCount"
      ? result.successes
      : -result.strokes;
  }
  let best: DrillResult | null = null;
  for (const result of sessions) {
    if (
      !best ||
      score(result) > score(best) ||
      (score(result) === score(best) && newestFirst(result, best) < 0)
    )
      best = result;
  }
  return best;
}

export function isLateDrillSession(
  result: DrillResult,
  assignment: DrillAssignment,
) {
  return (
    result.assignmentId === assignment.id &&
    assignment.dueOn !== null &&
    result.performedOn > assignment.dueOn
  );
}

export function drillAssignmentProgress(
  assignment: DrillAssignment,
  sessions: readonly DrillResult[],
) {
  const linked = sessions.filter(
    (result) => result.assignmentId === assignment.id,
  );
  const eligible = linked.filter(
    (result) => result.performedOn >= assignment.startsOn,
  );
  const late = eligible.filter((result) =>
    isLateDrillSession(result, assignment),
  ).length;
  const onTime = eligible.length - late;
  const hasTarget =
    assignment.targetSuccesses !== null || assignment.targetStrokes !== null;
  return {
    sessions: eligible,
    invalidCount: linked.length - eligible.length,
    onTime,
    late,
    completionPercent:
      (Math.min(onTime, assignment.requiredSessions) * 100) /
      assignment.requiredSessions,
    complete: onTime >= assignment.requiredSessions,
    targetHits: hasTarget
      ? eligible.filter((result) => meetsDrillTarget(result, assignment)).length
      : null,
  };
}

export type DrillAssignmentProgress = ReturnType<
  typeof drillAssignmentProgress
>;

export function teamDrillAssignmentProgress(
  assignment: DrillAssignment,
  participants: readonly { playerId: string; eligible: boolean }[],
  sessions: readonly DrillResult[],
) {
  const byPlayer = new Map<string, DrillResult[]>(
    participants.map(({ playerId }) => [playerId, []]),
  );
  let invalidCount = 0;
  for (const session of sessions) {
    const playerSessions = byPlayer.get(session.playerId);
    if (!playerSessions || session.assignmentId !== assignment.id) {
      invalidCount += 1;
      continue;
    }
    playerSessions.push(session);
  }
  const rows = new Map<string, DrillAssignmentProgress>();
  let active = 0;
  let complete = 0;
  for (const [playerId, playerSessions] of byPlayer) {
    const progress = drillAssignmentProgress(assignment, playerSessions);
    rows.set(playerId, progress);
    invalidCount += progress.invalidCount;
  }
  for (const { playerId, eligible } of participants) {
    if (!eligible) continue;
    active += 1;
    if (rows.get(playerId)?.complete) complete += 1;
  }
  return { rows, active, complete, invalidCount };
}
