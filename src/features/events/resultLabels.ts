import type { OfficialRound } from "../../domain/golf/round";

export const confirmedOutcomeLabels = {
  completed: "Completed",
  dns: "Did not start",
  wd: "Withdrawn",
  dq: "Disqualified",
  cancelled: "Cancelled",
};

export function resultLabel(result: OfficialRound["result"]) {
  if (result.grossScore !== null) return `${result.grossScore} strokes`;
  return result.outcome === "pending"
    ? "Result pending"
    : confirmedOutcomeLabels[result.outcome];
}
