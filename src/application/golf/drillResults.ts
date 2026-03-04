import type {
  DrillResult,
  DrillResultInput,
  DrillResultRecord,
  DrillResultSource,
} from "../../domain/golf/drillResult";
import type { GolfPage } from "./repositories";

export type DrillResultCursor = { date: string; id: string };

export interface DrillResults {
  getResult(id: string): Promise<DrillResultRecord | null>;
  listPlayerResults(
    uid: string,
    seasonId: string,
    after: DrillResultCursor | null,
  ): Promise<GolfPage<DrillResult, DrillResultCursor>>;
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
