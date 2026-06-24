import type { DrillAssignments } from "../../application/golf/assignments";
import type { DrillLibrary } from "../../application/golf/drills";
import type { DrillResults } from "../../application/golf/drillResults";
import { demoTeamId } from "../../application/identity/repository";
import type { AssignmentMember } from "../../domain/golf/drillAssignment";
import type { Season } from "../../domain/identity/schemas";

export type PlayerPracticeServices = {
  uid: string;
  seasonId: string;
  season: Season;
  timeZone: string;
  library: DrillLibrary;
  assignments: DrillAssignments;
  results: DrillResults;
};

export function practiceQueryScope(uid: string, seasonId: string) {
  return ["player-drills", demoTeamId, uid, seasonId];
}

export async function readReleasedAssignment(
  assignments: DrillAssignments,
  link: AssignmentMember,
  seasonId: string,
) {
  const assignment = await assignments.getAssignment(link.assignmentId);
  return assignment &&
    assignment.versionId === link.versionId &&
    assignment.releaseNumber === link.releaseNumber &&
    assignment.seasonId === seasonId
    ? assignment
    : null;
}
