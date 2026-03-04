import type {
  AssignmentMember,
  AssignmentPreparation,
  AssignmentStatus,
  AssignmentTerms,
  DrillAssignment,
} from "../../domain/golf/drillAssignment";
import {
  assignmentBatchSize,
  maxAssignmentRecipients,
} from "../../domain/golf/drillAssignment";
import { GolfRepositoryError, type GolfPage } from "./repositories";

type ReleaseStep =
  | { status: "preparing"; ready: number; total: number }
  | { status: "published"; assignment: DrillAssignment };

export interface DrillAssignments {
  getAssignment(id: string): Promise<DrillAssignment | null>;
  getPlayerLink(id: string, uid: string): Promise<AssignmentMember | null>;
  listAssignments(
    seasonId: string,
    after: number | null,
  ): Promise<GolfPage<DrillAssignment, number>>;
  listMembers(
    assignmentId: string,
  ): Promise<{ records: AssignmentMember[]; invalidCount: number }>;
  listPlayerLinks(
    uid: string,
    seasonId: string,
    after: number | null,
  ): Promise<GolfPage<AssignmentMember, number>>;
  getPreparation(): Promise<AssignmentPreparation | null>;
  beginPreparation(input: {
    uid: string;
    id: string;
    terms: AssignmentTerms;
    playerIds: readonly string[];
  }): Promise<void>;
  advancePreparation(uid: string, id: string): Promise<ReleaseStep>;
  discardPreparation(id: string): Promise<void>;
  setAssignmentStatus(
    id: string,
    status: Exclude<AssignmentStatus, "active">,
  ): Promise<void>;
  cancelMember(assignmentId: string, playerId: string): Promise<void>;
}

export async function publishDrillAssignment(
  repository: DrillAssignments,
  uid: string,
  id: string,
  onProgress: (ready: number, total: number) => void,
) {
  const maxSteps = Math.ceil(maxAssignmentRecipients / assignmentBatchSize) + 1;
  for (let index = 0; index < maxSteps; index += 1) {
    const result = await repository.advancePreparation(uid, id);
    if (result.status === "published") return result.assignment;
    onProgress(result.ready, result.total);
  }
  throw new GolfRepositoryError(
    "conflict",
    "The assignment needs review before it can be published.",
  );
}
