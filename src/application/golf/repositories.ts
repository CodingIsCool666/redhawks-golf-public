import type {
  AssignedRound,
  EventInput,
  EventRoundEntries,
  EventRoundInput,
  EventStatus,
  GolfEvent,
  GolfEventRound,
  TournamentLineup,
} from "../../domain/golf/event";
import type {
  Course,
  CourseInput,
  Tee,
  TeeInput,
} from "../../domain/golf/course";
import type {
  CoachResultInput,
  OfficialRound,
  OfficialDetailSubmission,
  PracticeRound,
  PracticeSubmission,
  RoundRecord,
} from "../../domain/golf/round";
import type {
  OfficialCorrection,
  OfficialCorrectionInput,
} from "../../domain/golf/correction";

export type CourseCursor = { label: string; id: string };
export type PracticeCursor = { playedOn: string; id: string };
export type EventCursor = { seconds: number; nanoseconds: number; id: string };
export type EventRoundCursor = { sequence: number; id: string };
export type GolfPage<T, Cursor> = {
  records: T[];
  invalidCount: number;
  nextCursor: Cursor | null;
};

export class GolfRepositoryError extends Error {
  constructor(
    readonly code: "conflict" | "ineligible" | "invalid-record",
    message: string,
  ) {
    super(message);
    this.name = "GolfRepositoryError";
  }
}

export interface CourseLibrary {
  listCourses(
    visibility: "active" | "all",
    cursor: CourseCursor | null,
  ): Promise<GolfPage<Course, CourseCursor>>;
  listTees(
    courseId: string,
    visibility: "active" | "all",
    cursor: CourseCursor | null,
  ): Promise<GolfPage<Tee, CourseCursor>>;
  saveCourse(
    uid: string,
    id: string,
    input: CourseInput,
    baseUpdatedAt: number | null,
  ): Promise<void>;
  saveTee(
    uid: string,
    id: string,
    input: TeeInput,
    baseVersion: number | null,
  ): Promise<void>;
}

export interface PracticeRepository {
  listPractice(
    seasonId: string,
    playerId: string | null,
    cursor: PracticeCursor | null,
  ): Promise<GolfPage<PracticeRound, PracticeCursor>>;
  getPractice(roundId: string): Promise<RoundRecord | null>;
  savePractice(uid: string, submission: PracticeSubmission): Promise<void>;
  removePractice(
    uid: string,
    roundId: string,
    seasonId: string,
    resultRevision: number,
    detailRevision: number,
  ): Promise<void>;
}

export interface OfficialRoundRepository {
  listPlayerSlots(
    uid: string,
    seasonId: string,
    cursor: PracticeCursor | null,
  ): Promise<GolfPage<OfficialRound, PracticeCursor>>;
  listOfficialRounds(
    seasonId: string,
    kind: OfficialRound["kind"],
    playerId: string | null,
    cursor: PracticeCursor | null,
  ): Promise<GolfPage<OfficialRound, PracticeCursor>>;
  getAssignedRound(uid: string, id: string): Promise<AssignedRound | null>;
  saveDetail(uid: string, input: OfficialDetailSubmission): Promise<void>;
  confirmResult(
    uid: string,
    roundId: string,
    input: CoachResultInput,
  ): Promise<void>;
  correctResult(
    uid: string,
    roundId: string,
    input: OfficialCorrectionInput,
  ): Promise<void>;
  getCorrectionReceipt(
    roundId: string,
    resultRevision: number,
  ): Promise<{ slot: OfficialRound; correction: OfficialCorrection }>;
  listCorrections(
    roundId: string,
    beforeRevision: number | null,
  ): Promise<GolfPage<OfficialCorrection, number>>;
}

export interface EventRepository {
  listTournaments(
    seasonId: string,
    cursor: string | null,
  ): Promise<GolfPage<GolfEvent, string>>;
  getLineup(roundId: string): Promise<TournamentLineup | null>;
  postLineup(
    roundId: string,
    ids: readonly string[],
    roundVersion: number,
    lineupVersion: number | null,
  ): Promise<void>;
  listEvents(
    seasonId: string,
    cursor: EventCursor | null,
  ): Promise<GolfPage<GolfEvent, EventCursor>>;
  getEvent(eventId: string): Promise<GolfEvent | null>;
  getRound(roundId: string): Promise<GolfEventRound | null>;
  listRounds(
    eventId: string,
    cursor: EventRoundCursor | null,
  ): Promise<GolfPage<GolfEventRound, EventRoundCursor>>;
  listScheduledRounds(
    from: string,
    through: string,
    cursor: PracticeCursor | null,
  ): Promise<GolfPage<GolfEventRound, PracticeCursor>>;
  saveEvent(
    uid: string,
    id: string,
    seasonId: string,
    input: EventInput,
    baseUpdatedAt: number | null,
  ): Promise<void>;
  saveRound(
    uid: string,
    id: string,
    eventId: string,
    input: EventRoundInput,
    baseUpdatedAt: number | null,
  ): Promise<void>;
  setStatus(
    target: { kind: "event" | "round"; id: string },
    status: EventStatus,
    baseUpdatedAt: number,
  ): Promise<void>;
  getRoundEntries(roundId: string): Promise<EventRoundEntries | null>;
  confirmRoundEntries(
    uid: string,
    roundId: string,
    playerIds: readonly string[],
    baseUpdatedAt: number,
    lineupVersion?: number | null,
  ): Promise<void>;
  getConfirmedRoundSetup(
    roundId: string,
  ): Promise<{ round: GolfEventRound; entries: EventRoundEntries }>;
  getOfficialSlots(
    round: GolfEventRound,
    kind: OfficialRound["kind"],
    playerIds: readonly string[],
  ): Promise<OfficialRound[]>;
  listOfficialSlots(
    round: GolfEventRound,
    kind: OfficialRound["kind"],
  ): Promise<{ records: OfficialRound[]; invalidCount: number }>;
  createOfficialSlot(
    uid: string,
    roundId: string,
    playerId: string,
  ): Promise<void>;
}
