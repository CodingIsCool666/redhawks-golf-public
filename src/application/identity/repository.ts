import type {
  JoinRequest,
  Member,
  RosterEntry,
  Season,
  Team,
} from "../../domain/identity/schemas";

export const demoTeamId = "demo-team";

export type IdentityRead<T> =
  { status: "ready"; value: T | null } | { status: "unavailable" };

export type IdentityPage<T> = { entries: T[]; nextCursor: string | null };

export interface IdentityRepository {
  watchMember(
    uid: string,
    receive: (result: IdentityRead<Member>) => void,
  ): () => void;
  watchRequest(
    uid: string,
    receive: (result: IdentityRead<JoinRequest>) => void,
  ): () => void;
  getTeamContext(): Promise<{ team: Team; season: Season | null }>;
  listRequests(cursor: string | null): Promise<IdentityPage<JoinRequest>>;
  listRoster(cursor: string | null): Promise<IdentityPage<RosterEntry>>;
  getRosterEntry(uid: string): Promise<RosterEntry | null>;
  submitRequest(uid: string, displayName: string): Promise<void>;
  cancelRequest(uid: string): Promise<void>;
  reviewRequest(
    coachUid: string,
    uid: string,
    status: "approved" | "denied" | "reset",
  ): Promise<void>;
  revokePlayer(coachUid: string, uid: string): Promise<void>;
}
