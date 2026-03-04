import type {
  Drill,
  DrillProtocol,
  DrillVersion,
} from "../../domain/golf/drill";
import type { GolfPage } from "./repositories";

export type DrillEntry = Drill & { id: string };
export type DrillVersionEntry = DrillVersion & { id: string };
export type DrillCursor<Value extends string | number> = {
  value: Value;
  id: string;
};

export interface DrillLibrary {
  getDrill(id: string): Promise<Drill | null>;
  getAvailableDrill(id: string): Promise<Drill | null>;
  getVersion(id: string): Promise<DrillVersion | null>;
  listDrills(
    visibility: "active" | "all",
    cursor: DrillCursor<string> | null,
  ): Promise<GolfPage<DrillEntry, DrillCursor<string>>>;
  listVersions(
    drillId: string,
    cursor: DrillCursor<number> | null,
  ): Promise<GolfPage<DrillVersionEntry, DrillCursor<number>>>;
  saveVersion(input: {
    uid: string;
    drillId: string;
    versionId: string;
    expectedVersionId: string | null;
    protocol: DrillProtocol;
  }): Promise<DrillVersion>;
  archiveDrill(drillId: string, expectedVersionId: string): Promise<void>;
}
