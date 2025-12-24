import { demoTeamId } from "../../application/identity/repository";

export function practiceDraftKey(uid: string) {
  return ["practice-drafts", demoTeamId, uid] as const;
}

export function practiceRoundKey(uid: string) {
  return ["practice-rounds", demoTeamId, uid] as const;
}

export function officialRoundKey(uid: string) {
  return ["official-rounds", demoTeamId, uid] as const;
}
