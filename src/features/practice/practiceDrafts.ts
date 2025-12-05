import { demoTeamId } from "../../application/identity/repository";
import {
  createDraftDatabase,
  createRoundDraftRepository,
} from "../../infrastructure/local/roundDrafts";

const database = createDraftDatabase();

export function practiceDrafts(uid: string) {
  return createRoundDraftRepository(database, { teamId: demoTeamId, uid });
}

export type PracticeDrafts = ReturnType<typeof practiceDrafts>;
