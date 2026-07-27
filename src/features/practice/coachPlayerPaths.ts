import { matchPath } from "react-router-dom";
import { documentIdSchema } from "../../domain/golf/values";

export const coachPlayersPath = "/coach/players";
export const coachPlayerRoute = `${coachPlayersPath}/:playerId`;
export const coachPlayerPracticeRoute = `${coachPlayerRoute}/practice`;

export function coachPlayerPath(uid: string, practice = false) {
  return `${coachPlayersPath}/${uid}${practice ? "/practice" : ""}`;
}

export function isCoachPlayerPath(path: string) {
  if (path === coachPlayersPath) return true;
  const match =
    matchPath(coachPlayerRoute, path) ??
    matchPath(coachPlayerPracticeRoute, path);
  return documentIdSchema.safeParse(match?.params.playerId).success;
}
