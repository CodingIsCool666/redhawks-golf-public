import type {
  Course,
  CourseInput,
  Tee,
  TeeInput,
} from "../../domain/golf/course";
import type {
  PracticeRound,
  PracticeSubmission,
  RoundRecord,
} from "../../domain/golf/round";

export type CourseCursor = { label: string; id: string };
export type PracticeCursor = { playedOn: string; id: string };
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
