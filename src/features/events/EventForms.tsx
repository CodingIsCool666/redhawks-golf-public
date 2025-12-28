import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import { GolfRepositoryError } from "../../application/golf/repositories";
import type {
  CourseCursor,
  CourseLibrary,
} from "../../application/golf/repositories";
import { demoTeamId } from "../../application/identity/repository";
import {
  eventInputSchema,
  eventRoundInputSchema,
} from "../../domain/golf/event";
import type {
  EventInput,
  EventRoundInput,
  EventStatus,
  GolfEvent,
  GolfEventRound,
} from "../../domain/golf/event";
import { localGolfDate } from "../../domain/golf/values";
import type { Season, Team } from "../../domain/identity/schemas";
import { segmentName } from "../courses/courseForms";

function saveError(error: unknown) {
  return error instanceof GolfRepositoryError
    ? error.message
    : "Couldn’t save the changes. Check your connection and try again.";
}

export function EventForm({
  event,
  save,
  cancel,
}: {
  event?: GolfEvent;
  save: (id: string, values: EventInput) => Promise<void>;
  cancel: () => void;
}) {
  const [id] = useState(() => event?.id ?? crypto.randomUUID());
  const [validation, setValidation] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  const mutation = useMutation({
    mutationFn: (values: EventInput) => save(id, values),
  });
  useEffect(() => heading.current?.focus(), []);

  function submit(submission: FormEvent<HTMLFormElement>) {
    submission.preventDefault();
    if (mutation.isPending) return;
    mutation.reset();
    const values = new FormData(submission.currentTarget);
    const input = eventInputSchema.safeParse({
      name: String(values.get("name") ?? "").trim(),
      type: event?.type ?? values.get("type"),
    });
    if (!input.success) {
      setValidation("Enter an event name and choose an event type.");
      return;
    }
    setValidation("");
    mutation.mutate(input.data);
  }

  return (
    <section className="event-form-panel" aria-labelledby={headingId}>
      <h2 id={headingId} ref={heading} tabIndex={-1}>
        {event ? "Edit event name" : "Event details"}
      </h2>
      <form onSubmit={submit}>
        <fieldset className="event-form-fields" disabled={mutation.isPending}>
          <label>
            Event name
            <input
              name="name"
              defaultValue={event?.name ?? ""}
              maxLength={120}
              required
            />
          </label>
          {!event && (
            <label>
              Event type
              <select name="type" defaultValue="tournament">
                <option value="tournament">Tournament</option>
                <option value="qualifier">Qualifier</option>
              </select>
            </label>
          )}
        </fieldset>
        {(validation || mutation.isError) && (
          <p className="identity-error event-message" role="alert">
            {validation || saveError(mutation.error)}
          </p>
        )}
        <div className="event-actions">
          <button
            className="button button-primary"
            disabled={mutation.isPending}
          >
            {mutation.isPending
              ? "Saving…"
              : event
                ? "Save name"
                : "Create event"}
          </button>
          <button
            className="button button-secondary"
            type="button"
            onClick={cancel}
            disabled={mutation.isPending}
          >
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}

const firstPage: CourseCursor | null = null;

export function TeePicker({
  courses,
  uid,
}: {
  courses: CourseLibrary;
  uid: string;
}) {
  const [courseId, setCourseId] = useState("");
  const [teeId, setTeeId] = useState("");
  const coursePages = useInfiniteQuery({
    queryKey: ["course-picker", demoTeamId, uid, "courses"],
    queryFn: ({ pageParam }) => courses.listCourses("active", pageParam),
    initialPageParam: firstPage as CourseCursor | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchOnMount: "always",
  });
  const teePages = useInfiniteQuery({
    queryKey: ["course-picker", demoTeamId, uid, "tees", courseId],
    queryFn: ({ pageParam }) => courses.listTees(courseId, "active", pageParam),
    initialPageParam: firstPage as CourseCursor | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: Boolean(courseId),
    refetchOnMount: "always",
  });
  const activeCourses =
    coursePages.data?.pages.flatMap((page) => page.records) ?? [];
  const activeTees = teePages.data?.pages.flatMap((page) => page.records) ?? [];
  const tee = activeTees.find((candidate) => candidate.id === teeId);
  const invalidCourses = coursePages.data?.pages.some(
    (page) => page.invalidCount,
  );
  const invalidTees = teePages.data?.pages.some((page) => page.invalidCount);
  return (
    <>
      <label>
        Course
        <select
          name="courseId"
          value={courseId}
          onChange={(change) => {
            setCourseId(change.target.value);
            setTeeId("");
          }}
          required
          disabled={activeCourses.length === 0}
        >
          <option value="">
            {coursePages.isPending ? "Loading courses…" : "Choose a course"}
          </option>
          {activeCourses.map((course) => (
            <option key={course.id} value={course.id}>
              {course.name}
            </option>
          ))}
        </select>
      </label>
      {coursePages.hasNextPage && (
        <button
          className="text-link event-load-link"
          type="button"
          disabled={coursePages.isFetching}
          onClick={() => void coursePages.fetchNextPage()}
        >
          {coursePages.isFetchingNextPage
            ? "Loading courses…"
            : coursePages.isFetchNextPageError
              ? "Retry loading more courses"
              : "Load more courses"}
        </button>
      )}
      {coursePages.isError && !coursePages.isFetchNextPageError && (
        <p className="event-hint" role="alert">
          Courses couldn’t be loaded.{" "}
          <button
            className="text-link"
            type="button"
            onClick={() => void coursePages.refetch()}
          >
            Try again
          </button>
        </p>
      )}
      {coursePages.isSuccess &&
        activeCourses.length === 0 &&
        !coursePages.hasNextPage && (
          <p className="event-hint">
            Add an active course in the{" "}
            <Link className="text-link" to="/coach/courses">
              course library
            </Link>
            .
          </p>
        )}
      <label>
        Tee
        <select
          name="teeId"
          value={teeId}
          onChange={(change) => setTeeId(change.target.value)}
          disabled={activeTees.length === 0}
          required
        >
          <option value="">
            {courseId && teePages.isPending ? "Loading tees…" : "Choose a tee"}
          </option>
          {activeTees.map((item) => (
            <option key={item.id} value={item.id}>
              {[item.label, item.ratingCategory].filter(Boolean).join(" · ")}
            </option>
          ))}
        </select>
      </label>
      {teePages.hasNextPage && (
        <button
          className="text-link event-load-link"
          type="button"
          disabled={teePages.isFetching}
          onClick={() => void teePages.fetchNextPage()}
        >
          {teePages.isFetchingNextPage
            ? "Loading tees…"
            : teePages.isFetchNextPageError
              ? "Retry loading more tees"
              : "Load more tees"}
        </button>
      )}
      {courseId && teePages.isError && !teePages.isFetchNextPageError && (
        <p className="event-hint" role="alert">
          Tees couldn’t be loaded.{" "}
          <button
            className="text-link"
            type="button"
            onClick={() => void teePages.refetch()}
          >
            Try again
          </button>
        </p>
      )}
      {courseId &&
        teePages.isSuccess &&
        activeTees.length === 0 &&
        !teePages.hasNextPage && (
          <p className="event-hint">
            This course has no active tees. Add a tee in the course library.
          </p>
        )}
      {(invalidCourses || invalidTees) && (
        <p className="identity-error event-hint" role="alert">
          Some course templates couldn’t be read. Review them in the course
          library.
        </p>
      )}
      <label>
        Holes
        <select
          key={teeId}
          name="segmentKey"
          defaultValue=""
          required
          disabled={!tee}
        >
          <option value="">Choose the holes</option>
          {Object.keys(tee?.segments ?? {}).map((key) => (
            <option key={key} value={key}>
              {segmentName(key)}
            </option>
          ))}
        </select>
      </label>
      <input type="hidden" name="teeVersion" value={tee?.version ?? ""} />
    </>
  );
}

export function readTeeSelection(values: FormData) {
  return {
    courseId: values.get("courseId"),
    teeId: values.get("teeId"),
    teeVersion: Number(values.get("teeVersion")),
    segmentKey: values.get("segmentKey"),
  };
}

export function TeeDescription({
  snapshot,
}: {
  snapshot: GolfEventRound["courseSnapshot"];
}) {
  return (
    <p className="event-course">
      <strong>{snapshot.courseName}</strong>
      <span>
        {[
          snapshot.teeLabel,
          snapshot.ratingCategory,
          segmentName(snapshot.segmentKey),
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
    </p>
  );
}

export function EventRoundForm({
  uid,
  courses,
  season,
  timezone,
  nextSequence,
  round,
  save,
  cancel,
}: {
  uid: string;
  courses: CourseLibrary;
  season: Season;
  timezone: Team["timezone"];
  nextSequence: number | undefined;
  round: GolfEventRound | null;
  save: (id: string, values: EventRoundInput) => Promise<void>;
  cancel: () => void;
}) {
  const [id] = useState(() => round?.id ?? crypto.randomUUID());
  const [changeTee, setChangeTee] = useState(round === null);
  const [validation, setValidation] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  const mutation = useMutation({
    mutationFn: (values: EventRoundInput) => save(id, values),
  });
  useEffect(() => heading.current?.focus(), []);
  const today = localGolfDate(new Date(), timezone);
  const earliest = today < season.startsOn ? season.startsOn : today;
  const defaultDate = earliest > season.endsOn ? season.endsOn : earliest;

  function submit(submission: FormEvent<HTMLFormElement>) {
    submission.preventDefault();
    if (mutation.isPending) return;
    mutation.reset();
    const values = new FormData(submission.currentTarget);
    const input = eventRoundInputSchema.safeParse({
      sequence: Number(values.get("sequence")),
      playedOn: values.get("playedOn"),
      tee: changeTee ? readTeeSelection(values) : null,
    });
    if (!input.success) {
      setValidation(
        "Enter the round number and date, then choose a course, tee and holes.",
      );
      return;
    }
    setValidation("");
    mutation.mutate(input.data);
  }

  return (
    <section className="event-form-panel" aria-labelledby={headingId}>
      <h3 id={headingId} ref={heading} tabIndex={-1}>
        {round ? `Edit round ${round.sequence}` : "Add a round"}
      </h3>
      <form onSubmit={submit}>
        <fieldset className="event-form-fields" disabled={mutation.isPending}>
          <div className="event-date-fields">
            <label>
              Round number
              <input
                name="sequence"
                type="number"
                min={1}
                max={999}
                step={1}
                defaultValue={round?.sequence ?? nextSequence}
                required
              />
            </label>
            <label>
              Round date
              <input
                name="playedOn"
                type="date"
                min={season.startsOn}
                max={season.endsOn}
                defaultValue={round?.playedOn ?? defaultDate}
                required
              />
            </label>
          </div>
          {round && (
            <div className="saved-event-tee">
              <TeeDescription snapshot={round.courseSnapshot} />
              <button
                type="button"
                className="text-link"
                onClick={() => setChangeTee(!changeTee)}
              >
                {changeTee ? "Keep saved tee" : "Change course or tee"}
              </button>
            </div>
          )}
          {changeTee && <TeePicker courses={courses} uid={uid} />}
        </fieldset>
        {(validation || mutation.isError) && (
          <p className="identity-error event-message" role="alert">
            {validation || saveError(mutation.error)}
          </p>
        )}
        <div className="event-actions">
          <button
            className="button button-primary"
            disabled={mutation.isPending}
          >
            {mutation.isPending ? "Saving…" : "Save round"}
          </button>
          <button
            className="button button-secondary"
            type="button"
            onClick={cancel}
            disabled={mutation.isPending}
          >
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}

export function EventStatusActions({
  label,
  status,
  update,
}: {
  label: "event" | "round";
  status: EventStatus;
  update: (status: EventStatus) => Promise<void>;
}) {
  const [confirm, setConfirm] = useState<"closed" | "cancelled" | null>(null);
  const mutation = useMutation({
    mutationFn: update,
    onSuccess: () => setConfirm(null),
  });
  return (
    <div className="event-status-actions">
      {status === "open" && !confirm && (
        <div className="event-actions">
          <button
            type="button"
            className="text-link"
            onClick={() => {
              mutation.reset();
              setConfirm("closed");
            }}
          >
            Close {label}
          </button>
          <button
            type="button"
            className="text-link"
            onClick={() => {
              mutation.reset();
              setConfirm("cancelled");
            }}
          >
            Cancel {label}
          </button>
        </div>
      )}
      {status !== "open" && (
        <button
          type="button"
          className="text-link"
          disabled={mutation.isPending}
          onClick={() => mutation.mutate("open")}
        >
          {mutation.isPending ? "Reopening…" : `Reopen ${label}`}
        </button>
      )}
      {status === "open" && confirm && (
        <form
          onSubmit={(submission) => {
            submission.preventDefault();
            if (!mutation.isPending) mutation.mutate(confirm);
          }}
        >
          <fieldset disabled={mutation.isPending}>
            {confirm === "closed" ? (
              <label className="event-confirm-check">
                <input type="checkbox" required />
                <span>I’ve reviewed any outstanding entries and scores.</span>
              </label>
            ) : (
              <p className="event-hint">
                Official results for this {label} will be excluded while it’s
                cancelled.
              </p>
            )}
            <div className="event-actions">
              <button className="button button-primary">
                {mutation.isPending
                  ? "Saving…"
                  : confirm === "closed"
                    ? "Confirm close"
                    : "Confirm cancellation"}
              </button>
              <button
                type="button"
                className="text-link"
                onClick={() => {
                  mutation.reset();
                  setConfirm(null);
                }}
              >
                Go back
              </button>
            </div>
          </fieldset>
        </form>
      )}
      {mutation.isError && (
        <p className="identity-error event-message" role="alert">
          {saveError(mutation.error)}
        </p>
      )}
    </div>
  );
}
