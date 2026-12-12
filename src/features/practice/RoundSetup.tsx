import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Grid3X3, PencilLine } from "lucide-react";
import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDraftUpdateGuard } from "../../app/draftUpdateGuard";
import type {
  CourseCursor,
  CourseLibrary,
} from "../../application/golf/repositories";
import { demoTeamId } from "../../application/identity/repository";
import {
  copyCourseSnapshot,
  customPracticeSnapshot,
  standardSegments,
} from "../../domain/golf/course";
import { emptyQuickCounts } from "../../domain/golf/round";
import {
  holeKey,
  localDateSchema,
  localGolfDate,
  newPracticeRoundId,
} from "../../domain/golf/values";
import type { Season, Team } from "../../domain/identity/schemas";
import { DraftRepositoryError } from "../../infrastructure/local/roundDrafts";
import { segmentName } from "../courses/courseForms";
import type { PracticeDrafts } from "./practiceDrafts";
import { practiceDraftKey } from "./practiceQueryKeys";

const custom = "$other";
const firstPage: CourseCursor | null = null;

export function RoundSetup({
  uid,
  seasonId,
  season,
  team,
  courses,
  drafts,
  localOnly,
}: {
  uid: string;
  seasonId: string;
  season: Season;
  team: Team;
  courses: CourseLibrary;
  drafts: PracticeDrafts;
  localOnly: boolean;
}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const scope = ["course-picker", demoTeamId, uid];
  const [courseChoice, setCourseChoice] = useState<string | null>(null);
  const [teeChoice, setTeeChoice] = useState<string | null>(null);
  const [playedOnChoice, setPlayedOnChoice] = useState<string | null>(null);
  const [courseName, setCourseName] = useState("");
  const [pars, setPars] = useState("");
  const [segment, setSegment] = useState("");
  const [mode, setMode] = useState<"quick" | "detailed">("quick");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const starting = useRef(false);
  useDraftUpdateGuard(busy);
  const coursePages = useInfiniteQuery({
    queryKey: [...scope, "courses"],
    enabled: !localOnly,
    queryFn: ({ pageParam }) => courses.listCourses("active", pageParam),
    initialPageParam: firstPage as CourseCursor | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const courseRows =
    coursePages.data?.pages.flatMap((page) => page.records) ?? [];
  const courseId =
    courseChoice ??
    (coursePages.isSuccess &&
    courseRows.length === 0 &&
    !coursePages.hasNextPage
      ? custom
      : "");
  const course = courseRows.find((item) => item.id === courseId);
  const tees = useInfiniteQuery({
    queryKey: [...scope, "tees", course?.id],
    enabled: !localOnly && course !== undefined,
    queryFn: ({ pageParam }) => {
      if (!course) throw new Error("Choose a course.");
      return courses.listTees(course.id, "active", pageParam);
    },
    initialPageParam: firstPage as CourseCursor | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const teeRows = tees.data?.pages.flatMap((page) => page.records) ?? [];
  const teeId =
    teeChoice ??
    (teeRows.length === 1 && !tees.hasNextPage ? (teeRows[0]?.id ?? "") : "");
  const tee = teeRows.find((item) => item.id === teeId);
  const segments = Object.keys(tee?.segments ?? standardSegments);
  const standardOnly = segments.every((key) =>
    Object.hasOwn(standardSegments, key),
  );
  const today = localGolfDate(new Date(), team.timezone);
  const dateLimit = today < season.endsOn ? today : season.endsOn;

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (localOnly || starting.current) return;
    const form = new FormData(event.currentTarget);
    const playedOn = localDateSchema.safeParse(form.get("playedOn"));
    if (
      !playedOn.success ||
      playedOn.data < season.startsOn ||
      playedOn.data > dateLimit
    ) {
      setError("Choose a completed date in the active season.");
      return;
    }
    if (!segment || (courseId !== custom && (!course || !tee))) {
      setError("Choose the course, tee and holes you played.");
      return;
    }
    starting.current = true;
    setError("");
    setBusy(true);
    try {
      const snapshot =
        course && tee
          ? copyCourseSnapshot(course, tee, segment)
          : readCustomCourse(form, segment, mode);
      const draft = await drafts.create({
        courseSnapshot: snapshot,
        roundId: newPracticeRoundId(),
        seasonId,
        playedOn: playedOn.data,
        mode,
        draftDetail:
          mode === "quick"
            ? { mode, reportedGross: null, counts: emptyQuickCounts }
            : { mode, holes: {} },
        baseResultRevision: null,
        baseDetailRevision: null,
      });
      void client.invalidateQueries({ queryKey: practiceDraftKey(uid) });
      void navigate("/player/rounds/" + draft.roundId);
    } catch (failure) {
      starting.current = false;
      setError(
        failure instanceof DraftRepositoryError || failure instanceof SetupError
          ? failure.message
          : "Check the course and holes you played.",
      );
      setBusy(false);
    }
  }

  if (localOnly)
    return (
      <section className="entry-shell">
        <h1>Log a round</h1>
        <p role="status">Reconnect to continue setting up this round.</p>
        <Link className="text-link" to="/player/rounds">
          Back to rounds
        </Link>
      </section>
    );

  return (
    <section className="entry-shell" aria-labelledby="round-setup-title">
      <header className="entry-heading round-setup-heading">
        <Link
          className="entry-back"
          to="/player/rounds"
          aria-label="Rounds"
          title="Back to rounds"
        >
          <ArrowLeft size={20} aria-hidden="true" />
        </Link>
        <div>
          <p className="practice-overline">Practice round</p>
          <h1 id="round-setup-title">Log a round</h1>
        </div>
      </header>
      <form className="entry-form" onSubmit={(event) => void start(event)}>
        <div className="entry-fields">
          <label>
            Date played
            <input
              type="date"
              name="playedOn"
              required
              min={season.startsOn}
              max={dateLimit}
              value={playedOnChoice ?? dateLimit}
              onChange={(event) => setPlayedOnChoice(event.target.value)}
            />
          </label>
          <label>
            Course
            <select
              value={courseId}
              required
              onChange={(event) => {
                setCourseChoice(event.target.value);
                setTeeChoice(null);
                setSegment("");
                if (event.target.value !== custom) {
                  setCourseName("");
                  setPars("");
                }
              }}
            >
              <option value="">Choose a course</option>
              {courseRows.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
              <option value={custom}>Other course</option>
            </select>
          </label>
          {coursePages.isPending && coursePages.fetchStatus === "fetching" && (
            <p className="entry-hint" role="status">
              Loading team courses…
            </p>
          )}
          {coursePages.isError && (
            <p className="entry-hint" role="alert">
              Team courses couldn’t be loaded.{" "}
              <button
                type="button"
                className="text-link"
                onClick={() => void coursePages.refetch()}
              >
                Try again
              </button>
            </p>
          )}
          {coursePages.hasNextPage && (
            <button
              type="button"
              className="text-link entry-more"
              disabled={coursePages.isFetchingNextPage}
              onClick={() => void coursePages.fetchNextPage()}
            >
              Load more courses
            </button>
          )}
          {courseId === custom && (
            <label>
              Course name
              <input
                name="courseName"
                required
                maxLength={120}
                value={courseName}
                onChange={(event) => setCourseName(event.target.value)}
              />
            </label>
          )}
          {course && (
            <label>
              Tee
              <select
                value={teeId}
                required
                onChange={(event) => {
                  setTeeChoice(event.target.value);
                  setSegment("");
                }}
              >
                <option value="">Choose a tee</option>
                {teeRows.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {course && tees.isPending && tees.fetchStatus === "fetching" && (
            <p className="entry-hint" role="status">
              Loading tees…
            </p>
          )}
          {course && tees.isError && (
            <p className="entry-hint" role="alert">
              Tees couldn’t be loaded.{" "}
              <button
                type="button"
                className="text-link"
                onClick={() => void tees.refetch()}
              >
                Try again
              </button>
            </p>
          )}
          {course &&
            tees.isSuccess &&
            teeRows.length === 0 &&
            !tees.hasNextPage && (
              <p className="entry-hint">
                There are no active tees for this course. Choose Other course to
                enter it yourself.
              </p>
            )}
          {course && tees.hasNextPage && (
            <button
              type="button"
              className="text-link entry-more"
              disabled={tees.isFetchingNextPage}
              onClick={() => void tees.fetchNextPage()}
            >
              Load more tees
            </button>
          )}
          {(tee || courseId === custom) &&
            (standardOnly ? (
              <fieldset className="entry-mode entry-segment">
                <legend>Holes played</legend>
                <div>
                  {segments.map((key) => (
                    <label key={key}>
                      <input
                        type="radio"
                        name="segment"
                        value={key}
                        required
                        checked={segment === key}
                        onChange={() => setSegment(key)}
                      />
                      {segmentName(key)}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : (
              <label>
                Holes played
                <select
                  value={segment}
                  required
                  onChange={(event) => setSegment(event.target.value)}
                >
                  <option value="">Select</option>
                  {segments.map((key) => (
                    <option value={key} key={key}>
                      {segmentName(key)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
        </div>
        <fieldset className="entry-mode">
          <legend>Score format</legend>
          <div>
            <label>
              <input
                type="radio"
                name="mode"
                value="quick"
                checked={mode === "quick"}
                onChange={() => {
                  setMode("quick");
                  setPars("");
                }}
              />
              <PencilLine size={19} aria-hidden="true" />
              Total score
            </label>
            <label>
              <input
                type="radio"
                name="mode"
                value="detailed"
                checked={mode === "detailed"}
                onChange={() => setMode("detailed")}
              />
              <Grid3X3 size={19} aria-hidden="true" />
              Hole by hole
            </label>
          </div>
        </fieldset>
        {courseId === custom && mode === "detailed" && (
          <label>
            Pars in hole order
            <input
              name="pars"
              required
              value={pars}
              aria-describedby="custom-parse-hint"
              onChange={(event) => setPars(event.target.value)}
            />
            <span id="custom-parse-hint" className="entry-hint">
              Enter one par per hole, separated by spaces.
            </span>
          </label>
        )}
        {error && (
          <p className="identity-error" role="alert">
            {error}
          </p>
        )}
        <button
          className="button button-primary entry-continue"
          disabled={busy}
        >
          {busy ? "Saving draft…" : "Continue to score"}
          <ArrowRight size={17} aria-hidden="true" />
        </button>
      </form>
    </section>
  );
}

class SetupError extends Error {}

function readCustomCourse(
  form: FormData,
  key: string,
  mode: "quick" | "detailed",
) {
  const holeNumbers = Object.entries(standardSegments).find(
    ([segmentKey]) => segmentKey === key,
  )?.[1];
  if (!holeNumbers) throw new SetupError("Choose the holes you played.");
  const courseName = String(form.get("courseName") ?? "").trim();
  if (!courseName) throw new SetupError("Enter the course name.");
  const values = String(form.get("pars") ?? "")
    .trim()
    .split(/[ ,]+/);
  if (
    mode === "detailed" &&
    (values.length !== holeNumbers.length ||
      !values.every((par) => /^[2-7]$/.test(par)))
  ) {
    throw new SetupError("Enter a par from 2 to 7 for each played hole.");
  }
  return customPracticeSnapshot({
    courseName,
    teeLabel: null,
    holeNumbers,
    segmentKey: key,
    pars:
      mode === "detailed"
        ? Object.fromEntries(
            holeNumbers.map((number, index) => [
              holeKey(number),
              Number(values[index]),
            ]),
          )
        : null,
  });
}
