import { drillCategorySchema } from "../../domain/golf/drill";
import { assignmentIdSchema } from "../../domain/golf/drillAssignment";
import { drillResultIdSchema } from "../../domain/golf/drillResult";
import { documentIdSchema } from "../../domain/golf/values";

export const playerPracticePath = "/player/practice";
export const playerDrillLibraryPath = playerPracticePath + "/library";
export const playerSessionListPath = playerPracticePath + "/sessions";
export const playerDrillPath = (id: string) =>
  `${playerDrillLibraryPath}/${id}`;
export const playerAssignmentPath = (id: string) =>
  `${playerPracticePath}/assignments/${id}`;
export const playerSessionPath = (id: string) =>
  `${playerSessionListPath}/${id}`;

export function libraryReturnPath(path: string, params: URLSearchParams) {
  const skill = drillCategorySchema.safeParse(params.get("skill")).data;
  return skill ? `${path}?skill=${skill}` : path;
}

export function isPlayerDrillPath(path: string) {
  if (
    [
      playerPracticePath,
      playerPracticePath + "/tour",
      playerPracticePath + "/swing",
      playerDrillLibraryPath,
      playerSessionListPath,
    ].includes(path)
  )
    return true;
  if (!path.startsWith(playerPracticePath + "/")) return false;
  const [section, id, ...rest] = path
    .slice(playerPracticePath.length + 1)
    .split("/");
  if (rest.length !== 0) return false;
  if (section === "library") return documentIdSchema.safeParse(id).success;
  if (section === "assignments")
    return assignmentIdSchema.safeParse(id).success;
  return section === "sessions" && drillResultIdSchema.safeParse(id).success;
}
