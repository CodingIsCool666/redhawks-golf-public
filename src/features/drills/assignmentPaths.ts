import { assignmentIdSchema } from "../../domain/golf/drillAssignment";
import { documentIdSchema } from "../../domain/golf/values";

export const drillLibraryPath = "/coach/practice";
export const assignmentsPath = drillLibraryPath + "/assignments";
export const assignmentPath = (id: string) => `${assignmentsPath}/${id}`;
export const assignDrillPath = (id: string) => `${assignmentsPath}/new/${id}`;

export function getAssignmentPlayerId(state: unknown) {
  if (!state || typeof state !== "object" || !("assignmentPlayerId" in state))
    return null;
  const player = documentIdSchema.safeParse(state.assignmentPlayerId);
  return player.success ? player.data : null;
}

export function isCoachAssignmentPath(path: string) {
  if (path === assignmentsPath) return true;
  if (!path.startsWith(assignmentsPath + "/")) return false;
  const [first, second, ...rest] = path
    .slice(assignmentsPath.length + 1)
    .split("/");
  return (
    rest.length === 0 &&
    (first === "new"
      ? documentIdSchema.safeParse(second).success
      : second === undefined && assignmentIdSchema.safeParse(first).success)
  );
}
