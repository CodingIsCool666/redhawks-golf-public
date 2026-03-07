import type {
  DrillResult,
  DrillResultInput,
  DrillResultRecord,
  DrillResultSource,
} from "../../domain/golf/drillResult";
import type { GolfPage } from "./repositories";

export type DrillResultCursor = { date: string; id: string };
export type DrillProgressScope =
  { playerId: string; versionId: string } | { assignmentId: string };
export type DrillProgressRead = {
  records: DrillResult[];
  invalidCount: number;
  truncated: boolean;
};

export interface DrillResults {
  getResult(id: string): Promise<DrillResultRecord | null>;
  listPlayerResults(
    uid: string,
    seasonId: string,
    after: DrillResultCursor | null,
  ): Promise<GolfPage<DrillResult, DrillResultCursor>>;
  readProgress(
    seasonId: string,
    scope: DrillProgressScope,
  ): Promise<DrillProgressRead>;
  hasSameDaySession(
    uid: string,
    source: DrillResultSource,
    date: string,
    exceptId: string,
  ): Promise<boolean>;
  saveResult(
    uid: string,
    id: string,
    source: DrillResultSource,
    input: DrillResultInput,
    expectedRevision: number | null,
  ): Promise<DrillResult>;
  removeResult(
    uid: string,
    id: string,
    expectedRevision: number,
  ): Promise<void>;
}
