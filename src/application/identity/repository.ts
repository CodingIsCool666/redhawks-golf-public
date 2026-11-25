import type {
  Invitation,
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
  constructor(readonly code: "overlap" | "conflict" | "activity") {
    super(
      code === "activity"
        ? "These dates would leave out a saved round, event, assignment or drill session. Widen the date range and try again."
        : code === "overlap"
          ? "Choose dates that don’t overlap another season."
          : "The active season changed. Reload the calendar and review the dates.",
    );
    this.name = "SeasonChangeError";
  }
}

export class InvitationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvitationError";
  }
}

export interface IdentityRepository {
  activateCoachApproval(uid: string, email: string): Promise<boolean>;
  watchInvitation(
    id: string,
    receive: (result: IdentityRead<Invitation>) => void,
  ): () => void;
  listInvitations(cursor: string | null): Promise<IdentityPage<Invitation>>;
  invitePlayers(
    coachUid: string,
    entries: Pick<Invitation, "inviteId" | "displayName">[],
  ): Promise<void>;
  withdrawInvitation(invitation: Invitation): Promise<void>;
  editSeasonDates(input: {
    id: string;
    expected: Season;
    startsOn: string;
    endsOn: string;
  }): Promise<void>;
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
  submitRequest(uid: string, invitation: Invitation): Promise<void>;
  cancelRequest(uid: string): Promise<void>;
  reviewRequest(
    coachUid: string,
    uid: string,
    status: "approved" | "denied" | "reset",
  ): Promise<void>;
  revokePlayer(coachUid: string, uid: string): Promise<void>;
}
