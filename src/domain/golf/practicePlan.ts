import type { AssignmentMember, DrillAssignment } from "./drillAssignment";
import {
  bestDrillSession,
  chronologicalDrillSessions,
  drillAssignmentProgress,
  meetsDrillTarget,
  teamDrillAssignmentProgress,
  type DrillAssignmentProgress,
} from "./drillProgress";
import type { DrillResult } from "./drillResult";

export function practiceWeek(today: string) {
  // Today is already a team date. Step through calendar days, even across DST.
  const date = new Date(today + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  const monday = date.toISOString().slice(0, 10);
  date.setUTCDate(date.getUTCDate() + 6);
  return { monday, sunday: date.toISOString().slice(0, 10), today };
}
export type PracticeWeek = ReturnType<typeof practiceWeek>;

export function planAssignments(
  assignments: readonly DrillAssignment[],
  week: PracticeWeek,
) {
  return assignments
    .filter(
      (a) =>
        a.status === "active" &&
        a.startsOn <= week.today &&
        (a.dueOn === null || a.dueOn >= week.monday),
    )
    .sort(
      (a, b) =>
        Number(isPastDue(a, week)) - Number(isPastDue(b, week)) ||
        (a.dueOn ?? "9999-12-31").localeCompare(b.dueOn ?? "9999-12-31") ||
        b.releaseNumber - a.releaseNumber ||
        a.id.localeCompare(b.id),
    );
}

export function isPastDue(assignment: DrillAssignment, week: PracticeWeek) {
  return assignment.dueOn !== null && assignment.dueOn < week.today;
}

function series(assignment: DrillAssignment) {
  return {
    ...assignment.protocol,
    seasonId: assignment.seasonId,
    versionId: assignment.versionId,
  };
}

function planLine(
  assignment: DrillAssignment,
  progress: DrillAssignmentProgress,
  week: PracticeWeek,
) {
  const weekly = progress.sessions.filter(
    (session) =>
      session.performedOn >= week.monday && session.performedOn <= week.today,
  );
  return {
    assignment,
    weekly,
    credit: Math.min(progress.onTime, assignment.requiredSessions),
    complete: progress.complete,
    late: progress.late,
    pastDue: isPastDue(assignment, week),
  };
}

export function playerPlanLine(
  assignment: DrillAssignment,
  sessions: readonly DrillResult[],
  uid: string,
  seasonStart: string,
  week: PracticeWeek,
) {
  if (sessions.some((s) => s.playerId !== uid)) return null;
  const reviewed = chronologicalDrillSessions(sessions, series(assignment), {
    from: seasonStart,
    through: week.today,
  });
  const progress = drillAssignmentProgress(assignment, reviewed.sessions);
  if (reviewed.invalidCount || progress.invalidCount) return null;
  return {
    ...planLine(assignment, progress, week),
    best: bestDrillSession(reviewed.sessions),
  };
}

export type PlayerPlanLine = NonNullable<ReturnType<typeof playerPlanLine>>;

export function coachPlanLines(
  assignment: DrillAssignment,
  links: readonly AssignmentMember[],
  roster: ReadonlyMap<string, { active: boolean }>,
  sessions: readonly DrillResult[],
  week: PracticeWeek,
) {
  if (
    !links.length ||
    new Set(links.map((link) => link.playerId)).size !== links.length ||
    links.some(
      (link) =>
        link.assignmentId !== assignment.id ||
        link.seasonId !== assignment.seasonId ||
        link.releaseNumber !== assignment.releaseNumber ||
        link.versionId !== assignment.versionId ||
        (link.status === "active" && !roster.has(link.playerId)),
    )
  )
    return null;
  const reviewed = chronologicalDrillSessions(sessions, series(assignment), {
    from: assignment.startsOn,
    through: week.today,
  });
  const participants = links.map((link) => ({
    playerId: link.playerId,
    eligible:
      link.status === "active" && roster.get(link.playerId)?.active === true,
  }));
  const team = teamDrillAssignmentProgress(
    assignment,
    participants,
    reviewed.sessions,
  );
  if (reviewed.invalidCount || team.invalidCount) return null;
  const rows = new Map<string, ReturnType<typeof planLine>>();
  for (const { playerId, eligible } of participants) {
    const progress = team.rows.get(playerId);
    if (eligible && progress)
      rows.set(playerId, planLine(assignment, progress, week));
  }
  return rows;
}

export function planSummary(lines: readonly ReturnType<typeof planLine>[]) {
  let credit = 0,
    required = 0,
    logged = 0,
    hits = 0,
    targeted = 0,
    late = 0;
  for (const line of lines) {
    credit += line.credit;
    required += line.assignment.requiredSessions;
    logged += line.weekly.length;
    late += line.late;
    for (const session of line.weekly) {
      const hit = meetsDrillTarget(session, line.assignment);
      if (hit !== null) targeted++;
      if (hit) hits++;
    }
  }
  return {
    credit,
    required,
    logged,
    late,
    hits,
    targeted,
    complete: required > 0 && credit === required,
  };
}
