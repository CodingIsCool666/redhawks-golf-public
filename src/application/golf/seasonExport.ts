import type { ActiveRound } from "../../domain/golf/round";

export type ExportAccount = { uid: string; role: "player" | "coach" };
export type ExportSeason = { id: string; name: string };
export type ExportSelection = {
  seasonId: string;
  format: "csv" | "json";
  kind: ActiveRound["kind"] | "all";
  length: 9 | 18 | "all";
};

export type PreparedExport = {
  fileName: string;
  mimeType: string;
  content: string;
  recordCount: number;
  skippedCount: number;
};

export interface SeasonExportService {
  seasons(account: ExportAccount, signal: AbortSignal): Promise<ExportSeason[]>;
  prepare(
    account: ExportAccount,
    selection: ExportSelection,
    signal: AbortSignal,
  ): Promise<PreparedExport>;
}

export class SeasonExportError extends Error {
  constructor(readonly code: "access" | "invalid-record") {
    super(
      code === "access"
        ? "Your current team access couldn’t be confirmed."
        : "A saved record needs review before this export can be prepared.",
    );
    this.name = "SeasonExportError";
  }
}
