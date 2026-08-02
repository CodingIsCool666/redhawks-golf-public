import { demoTeamId } from "../../application/identity/repository";

export const eventsKey = (uid: string) => ["events", demoTeamId, uid];
export const upcomingRoundsKey = (uid: string) => [
  ...eventsKey(uid),
  "upcoming",
];
