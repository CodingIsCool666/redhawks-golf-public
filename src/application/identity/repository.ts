import type {
  JoinRequest,
  Member,
  RosterEntry,
  Season,
  SeasonInput,
  Team,
} from "../../domain/identity/schemas";

export const demoTeamId = "demo-team";

export type IdentityRead<T> =
  { status: "ready"; value: T | null } | { status: "unavailable" };

export type IdentityPage<T> = { entries: T[]; nextCursor: string | null };
export type SeasonEntry = { id: string; season: Season };

export class SeasonChangeError extends Error {
  constructor(readonly code: "overlap" | "conflict") {
    super(
      code === "overlap"
        ? "Choose dates after the current season that fit the team calendar."
        : "The active season changed. Reload the calendar and review the dates.",
    );
    this.name = "SeasonChangeError";
  }
}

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
  listSeasons(): Promise<SeasonEntry[]>;
  startSeason(input: {
    uid: string;
    id: string;
    values: SeasonInput;
    expectedActiveSeasonId: string | null;
  }): Promise<void>;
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
