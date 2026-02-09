import type {
  Drill,
  DrillProtocol,
  DrillVersion,
} from "../../domain/golf/drill";

export interface DrillLibrary {
  getDrill(id: string): Promise<Drill | null>;
  getVersion(id: string): Promise<DrillVersion | null>;
  saveVersion(input: {
    uid: string;
    drillId: string;
    versionId: string;
    expectedVersionId: string | null;
    protocol: DrillProtocol;
  }): Promise<DrillVersion>;
}
