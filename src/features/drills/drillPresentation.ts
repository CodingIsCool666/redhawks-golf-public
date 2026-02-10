import { DrillConflict, type DrillProtocol } from "../../domain/golf/drill";

export const drillCategoryLabels: Record<DrillProtocol["category"], string> = {
  putting: "Putting",
  shortGame: "Short game",
  approach: "Approach",
  driving: "Driving",
  courseManagement: "Course management",
  other: "Other",
};

export function drillWriteError(error: unknown) {
  if (error instanceof DrillConflict) return error.message;
  return "The change couldn’t be confirmed. Check your connection and try again.";
}
