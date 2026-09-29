import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  demoTeamId,
  SeasonChangeError,
} from "../../application/identity/repository";
import type { IdentityRepository } from "../../application/identity/repository";
import { seasonInputSchema } from "../../domain/identity/schemas";
import type { Season, SeasonInput } from "../../domain/identity/schemas";
import "./coachSeasons.css";

const format = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "UTC",
});
const blankSeason = { name: "", startsOn: "", endsOn: "" };
type Review = {
  id: string;
  values: SeasonInput;
  expectedActiveSeasonId: string | null;
  previousName: string | null;
};

function dateRange(season: Pick<SeasonInput, "startsOn" | "endsOn">) {
  return format.formatRange(
    new Date(`${season.startsOn}T00:00:00Z`),
    new Date(`${season.endsOn}T00:00:00Z`),
  );
}

export function CoachSeasons({
  uid,
  identity,
}: {
  uid: string;
  identity: IdentityRepository;
}) {
  const cache = useQueryClient();
  const [editing, setEditing] = useState<{
    id: string;
    expected: Season;
  } | null>(null);
  const [savedDates, setSavedDates] = useState(false);
  const [values, setValues] = useState<SeasonInput>(blankSeason);
  const [review, setReview] = useState<Review | null>(null);
  const [acknowledged, setAcknowledged] = useState<Review | null>(null);
  const [formError, setFormError] = useState("");
  const reviewTitle = useRef<HTMLHeadingElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const returningToForm = useRef(false);
  const calendar = useQuery({
    queryKey: ["identity", demoTeamId, uid, "seasons"],
    queryFn: async () => {
      const [context, entries] = await Promise.all([
        identity.getTeamContext(),
        identity.listSeasons(),
      ]);
      return { ...context, entries };
    },
  });
  const start = useMutation({
    networkMode: "always",
    mutationFn: ({ id, values, expectedActiveSeasonId }: Review) => {
      if (!navigator.onLine) throw new Error("Connection unavailable");
      return identity.startSeason({ uid, id, values, expectedActiveSeasonId });
    },
    onSuccess(_value, confirmed) {
      setAcknowledged(confirmed);
      setValues(blankSeason);
      setReview(null);
      void cache.invalidateQueries({ queryKey: ["identity", demoTeamId, uid] });
    },
  });
  useEffect(() => {
    if (review) reviewTitle.current?.focus();
    else if (returningToForm.current && nameField.current) {
      nameField.current.focus();
      returningToForm.current = false;
    }
  }, [review]);

  function checkDates(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!calendar.data) return;
    setFormError("");
    setSavedDates(false);
    start.reset();
    const input = seasonInputSchema.safeParse(values);
    if (!input.success) {
      setFormError("Enter a season name and a valid start and end date.");
      return;
    }
    const current = calendar.data.season;
    const { startsOn, endsOn } = input.data;
    if (
      (current && startsOn <= current.endsOn) ||
      calendar.data.entries.some(
        ({ season }) => startsOn <= season.endsOn && endsOn >= season.startsOn,
      )
    ) {
      setFormError(
        "Choose a start date after the current season and avoid overlapping other dates.",
      );
      return;
    }
    setReview({
      id: crypto.randomUUID(),
      values: input.data,
      expectedActiveSeasonId: calendar.data.team.activeSeasonId,
      previousName: current?.name ?? null,
    });
  }

  const current = calendar.data?.season;
  const waitingForCalendar =
    acknowledged &&
    calendar.data?.team.activeSeasonId === acknowledged.expectedActiveSeasonId;
  const calendarUnavailable = calendar.isError || waitingForCalendar;
  const past =
    calendar.data?.entries.filter(
      ({ id }) => id !== calendar.data.team.activeSeasonId,
    ) ?? [];

  return (
    <div className="seasons-workspace">
      <header className="seasons-heading">
        <Link className="text-link seasons-back" to="/coach/settings">
          <ArrowLeft size={17} aria-hidden="true" /> Back to settings
        </Link>
        <h1>Seasons</h1>
      </header>
      {savedDates && (
        <p role="status" className="season-confirmation">
          Season dates updated.
        </p>
      )}
      {acknowledged && (
        <p className="season-confirmation" role="status">
          {acknowledged.values.name} started.
          {acknowledged.previousName &&
            ` ${acknowledged.previousName} was archived.`}
        </p>
      )}
      {calendar.isPending || (waitingForCalendar && calendar.isFetching) ? (
        <p role="status">Checking the season calendar…</p>
      ) : calendarUnavailable ? (
        <section className="panel season-panel">
          <p role="alert">The season calendar couldn’t be loaded.</p>
          <button
            className="button button-secondary"
            type="button"
            onClick={() => void calendar.refetch()}
          >
            Try again
          </button>
        </section>
      ) : (
        <div className="seasons-grid">
          <section
            className="panel season-panel season-current"
            aria-labelledby="current-season-title"
          >
            <h2 id="current-season-title">Current season</h2>
            {current ? (
              <div className="season-current-detail">
                <strong>{current.name}</strong>
                <p>{dateRange(current)}</p>
                {editing ? (
                  <DateEditor
                    {...editing}
                    identity={identity}
                    finish={(saved) => {
                      setEditing(null);
                      setSavedDates(saved);
                      void calendar.refetch();
                    }}
                  />
                ) : (
                  <button
                    className="button button-secondary"
                    type="button"
                    disabled={!!review}
                    onClick={() => {
                      const id = calendar.data?.team.activeSeasonId;
                      if (id) {
                        setEditing({ id, expected: current });
                        setAcknowledged(null);
                        setSavedDates(false);
                      }
                    }}
                  >
                    Edit dates
                  </button>
                )}
              </div>
            ) : (
              <p>Start your first season to open scoring and team practice.</p>
            )}
          </section>
          <section
            className="panel season-panel"
            style={editing ? { display: "none" } : undefined}
            aria-labelledby="new-season-title"
          >
            {review ? (
              <>
                <h2 id="new-season-title" tabIndex={-1} ref={reviewTitle}>
                  Review season
                </h2>
                <dl className="season-review">
                  <dt>New season</dt>
                  <dd>{review.values.name}</dd>
                  <dt>Dates</dt>
                  <dd>{dateRange(review.values)}</dd>
                  {review.previousName && (
                    <>
                      <dt>Season to archive</dt>
                      <dd>{review.previousName}</dd>
                    </>
                  )}
                </dl>
                {review.previousName && (
                  <p>
                    Ask players to sync any pending rounds first. Starting the
                    new season closes score entry and withdraws the published
                    standings for {review.previousName}.
                  </p>
                )}
                {start.isError && (
                  <p className="identity-error" role="alert">
                    {start.error instanceof SeasonChangeError
                      ? start.error.message
                      : "The season change couldn’t be confirmed. Check your connection and try again."}
                  </p>
                )}
                {start.isPending && <p role="status">Starting the season…</p>}
                <div className="season-actions">
                  <button
                    className="button button-primary"
                    type="button"
                    disabled={start.isPending}
                    onClick={() => start.mutate(review)}
                  >
                    Start season
                  </button>
                  <button
                    className="button button-secondary"
                    type="button"
                    disabled={start.isPending}
                    onClick={() => {
                      if (
                        start.error instanceof SeasonChangeError &&
                        start.error.code === "conflict"
                      )
                        void calendar.refetch();
                      returningToForm.current = true;
                      setReview(null);
                      start.reset();
                    }}
                  >
                    Edit details
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2 id="new-season-title">Start a new season</h2>
                <form className="season-form" onSubmit={checkDates}>
                  <label>
                    Season name
                    <input
                      ref={nameField}
                      value={values.name}
                      maxLength={120}
                      required
                      onChange={(event) =>
                        setValues({ ...values, name: event.target.value })
                      }
                    />
                  </label>
                  <div className="season-date-fields">
                    <label>
                      Start date
                      <input
                        type="date"
                        value={values.startsOn}
                        required
                        onChange={(event) =>
                          setValues({ ...values, startsOn: event.target.value })
                        }
                      />
                    </label>
                    <label>
                      End date
                      <input
                        type="date"
                        value={values.endsOn}
                        min={values.startsOn || undefined}
                        required
                        onChange={(event) =>
                          setValues({ ...values, endsOn: event.target.value })
                        }
                      />
                    </label>
                  </div>
                  {formError && (
                    <p className="identity-error" role="alert">
                      {formError}
                    </p>
                  )}
                  <div className="season-actions">
                    <button className="button button-primary" type="submit">
                      Review season
                    </button>
                  </div>
                </form>
              </>
            )}
          </section>
          <section
            className="panel season-panel"
            aria-labelledby="other-seasons-title"
          >
            <h2 id="other-seasons-title">Other seasons</h2>
            {past.length === 0 ? (
              <p>No past or planned seasons.</p>
            ) : (
              <ul className="season-history">
                {past.map(({ id, season }) => (
                  <li key={id}>
                    <div>
                      <strong>{season.name}</strong>
                      <p>{dateRange(season)}</p>
                    </div>
                    <span>
                      {season.status === "archived"
                        ? "Archived"
                        : current && season.startsOn <= current.endsOn
                          ? "Closed"
                          : "Planned"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function DateEditor({
  id,
  expected,
  identity,
  finish,
}: {
  id: string;
  expected: Season;
  identity: IdentityRepository;
  finish: (saved: boolean) => void;
}) {
  const cache = useQueryClient();
  const [startsOn, setStart] = useState(expected.startsOn);
  const [endsOn, setEnd] = useState(expected.endsOn);
  const valid = seasonInputSchema.safeParse({
    name: expected.name,
    startsOn,
    endsOn,
  }).success;
  const unchanged =
    startsOn === expected.startsOn && endsOn === expected.endsOn;
  const shrink = startsOn > expected.startsOn || endsOn < expected.endsOn;
  const save = useMutation({
    networkMode: "always",
    mutationFn: async () => {
      if (!navigator.onLine) throw new Error("Offline");
      await identity.editSeasonDates({ id, expected, startsOn, endsOn });
    },
    onSuccess: async () => {
      await cache.invalidateQueries();
      finish(true);
    },
  });
  return (
    <form
      className="season-form date-correction"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid && !unchanged && !save.isPending) save.mutate();
      }}
    >
      <div className="season-date-fields">
        <label>
          Start date
          <input
            type="date"
            required
            value={startsOn}
            disabled={save.isPending}
            onChange={(e) => {
              save.reset();
              setStart(e.target.value);
            }}
          />
        </label>
        <label>
          End date
          <input
            type="date"
            required
            min={startsOn || undefined}
            value={endsOn}
            disabled={save.isPending}
            onChange={(e) => {
              save.reset();
              setEnd(e.target.value);
            }}
          />
        </label>
      </div>
      {!valid ? (
        <p role="alert" className="identity-error">
          Choose valid dates. The end date must be on or after the start date.
        </p>
      ) : shrink ? (
        <p className="muted">
          Ask players to sync their rounds first. We’ll check for saved activity
          outside the new dates.
        </p>
      ) : (
        <p className="muted">
          Your rounds, practice and standings stay in this season.
        </p>
      )}
      {save.isError && (
        <p role="alert" className="identity-error">
          {save.error instanceof SeasonChangeError
            ? save.error.message
            : "Couldn’t confirm the new dates. Check your connection and try again."}
        </p>
      )}
      <div className="season-actions">
        <button
          className="button button-primary"
          type="submit"
          disabled={save.isPending || unchanged || !valid}
        >
          {save.isPending ? "Checking dates…" : "Save dates"}
        </button>
        <button
          className="button button-secondary"
          type="button"
          disabled={save.isPending}
          onClick={() => finish(false)}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
