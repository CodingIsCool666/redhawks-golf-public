import { demoTeamId } from "../../application/identity/repository";

export const eventsKey = (uid: string) => ["events", demoTeamId, uid];
