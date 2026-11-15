import { eventIdSchema } from "../../domain/golf/values";

export const eventsPath = "/coach/events";
export const coachSchedulePath = eventsPath + "/team/schedule";
export const eventPath = (eventId: string) => `${eventsPath}/${eventId}`;
export const roundEntriesPath = (eventId: string, roundId: string) =>
  `${eventPath(eventId)}/rounds/${roundId}/entries`;

export function isCoachEventPath(path: string) {
  if (path === coachSchedulePath) return true;
  if (!path.startsWith(eventsPath + "/")) return false;
  const parts = path.slice(eventsPath.length + 1).split("/");
  return (
    eventIdSchema.safeParse(parts[0]).success &&
    (parts.length === 1 ||
      (parts.length === 4 &&
        parts[1] === "rounds" &&
        parts[3] === "entries" &&
        eventIdSchema.safeParse(parts[2]).success))
  );
}
