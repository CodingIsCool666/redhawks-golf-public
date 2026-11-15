import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  ChevronDown,
  Plus,
} from "lucide-react";
import { useRef, useState } from "react";
import { Link, Route, Routes, useNavigate, useParams } from "react-router-dom";
import type {
  CourseLibrary,
  EventCursor,
  EventRepository,
  EventRoundCursor,
  OfficialRoundRepository,
} from "../../application/golf/repositories";
import { demoTeamId } from "../../application/identity/repository";
import type { IdentityRepository } from "../../application/identity/repository";
import type {
  EventStatus,
  GolfEvent,
  GolfEventRound,
} from "../../domain/golf/event";
import { eventIdSchema, localGolfDate } from "../../domain/golf/values";
import type { Season, Team } from "../../domain/identity/schemas";
import { GolfDate } from "../practice/ScorecardSummary";
import {
  coachSchedulePath,
  eventPath,
  eventsPath,
  roundEntriesPath,
} from "./eventPaths";
import { TournamentSchedule } from "./TournamentSchedule";
import { eventsKey, upcomingRoundsKey } from "./eventQueryKeys";
import {
  EventForm,
  EventRoundForm,
  EventStatusActions,
  TeeDescription,
} from "./EventForms";
import { RoundEntries } from "./RoundEntries";
import "./events.css";

const statusLabels = { open: "Open", closed: "Closed", cancelled: "Cancelled" };
const eventTypes = { tournament: "Tournament", qualifier: "Qualifier" };
type ActiveSeason = { id: string; season: Season; timezone: Team["timezone"] };

function EventStatusLabel({ status }: { status: EventStatus }) {
  return (
    <span className="event-status-label" data-status={status} role="status">
      {statusLabels[status]}
    </span>
  );
}

function BackToEvents() {
  return (
    <Link className="back-link event-back" to={eventsPath}>
      <ArrowLeft size={17} aria-hidden="true" /> All events
    </Link>
  );
}

function EventLoadError({
  children,
  retry,
}: {
  children: string;
  retry: () => void;
}) {
  return (
    <div className="event-empty" role="alert">
      <p>{children}</p>
      <button className="text-link" onClick={retry} type="button">
        Try again
      </button>
    </div>
  );
}

export function CoachEvents({
  uid,
  identity,
  courses,
  events,
  official,
}: {
  uid: string;
  identity: IdentityRepository;
  courses: CourseLibrary;
  events: EventRepository;
  official: OfficialRoundRepository;
}) {
  const access = useQuery({
    queryKey: ["identity", demoTeamId, uid, "team"],
    queryFn: () => identity.getTeamContext(),
  });
  if (access.isPending) return <p role="status">Loading the team season…</p>;
  if (access.isError)
    return (
      <EventLoadError retry={() => void access.refetch()}>
        The team season couldn’t be loaded.
      </EventLoadError>
    );
  const { team, season } = access.data;
  const active =
    team.activeSeasonId && season?.status === "active"
      ? { id: team.activeSeasonId, season, timezone: team.timezone }
      : null;

  return (
    <div className="events-workspace">
      <Routes>
        <Route
          index
          element={<EventDirectory uid={uid} events={events} active={active} />}
        />
        <Route
          path="new"
          element={<NewEvent uid={uid} events={events} active={active} />}
        />
        <Route
          path="team/schedule"
          element={
            active ? (
              <TournamentSchedule
                coach
                uid={uid}
                events={events}
                official={official}
                seasonId={active.id}
                timeZone={active.timezone}
                seasonName={active.season.name}
              />
            ) : (
              <>
                <BackToEvents />
                <p className="event-empty">
                  The tournament schedule opens when a season starts.
                </p>
              </>
            )
          }
        />
        <Route
          path=":eventId"
          element={
            <EventDetail
              uid={uid}
              courses={courses}
              events={events}
              active={active}
            />
          }
        />
        <Route
          path=":eventId/rounds/:roundId/entries"
          element={
            <RoundEntries
              uid={uid}
              events={events}
              identity={identity}
              official={official}
              courses={courses}
              activeSeasonId={active?.id ?? null}
              today={localGolfDate(new Date(), team.timezone)}
            />
          }
        />
        <Route
          path="*"
          element={
            <>
              <BackToEvents />
              <h1 className="event-title">Event page unavailable</h1>
            </>
          }
        />
      </Routes>
    </div>
  );
}

function EventDirectory({
  uid,
  events,
  active,
}: {
  uid: string;
  events: EventRepository;
  active: ActiveSeason | null;
}) {
  const pages = useInfiniteQuery({
    queryKey: [...eventsKey(uid), "list", active?.id],
    queryFn: ({ pageParam }) => {
      if (!active) throw new Error("An active season is required.");
      return events.listEvents(active.id, pageParam);
    },
    enabled: active !== null,
    initialPageParam: null as EventCursor | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const rows = pages.data?.pages.flatMap((page) => page.records) ?? [];

  return (
    <section aria-labelledby="events-title">
      <header className="event-heading">
        <div>
          {active && <p className="event-eyebrow">{active.season.name}</p>}
          <h1 id="events-title" className="event-title">
            Events
          </h1>
          <p className="event-subtitle">Tournaments and qualifiers</p>
        </div>
        {active && (
          <div className="event-actions">
            <Link className="button button-secondary" to={coachSchedulePath}>
              <CalendarDays size={17} aria-hidden="true" /> Schedule
            </Link>
            <Link className="button button-primary" to={eventPath("new")}>
              <Plus size={17} aria-hidden="true" /> New event
            </Link>
          </div>
        )}
      </header>
      {!active ? (
        <div className="event-empty">
          <h2>No active season</h2>
          <p>Event setup opens when a season is active.</p>
        </div>
      ) : (
        <>
          {pages.isPending && (
            <p className="event-empty" role="status">
              Loading events…
            </p>
          )}
          {pages.isError && !pages.isFetchNextPageError && (
            <EventLoadError retry={() => void pages.refetch()}>
              Events couldn’t be loaded.
            </EventLoadError>
          )}
          {pages.data?.pages.some((page) => page.invalidCount) && (
            <p className="identity-error event-message" role="alert">
              Some events couldn’t be read.
            </p>
          )}
          {pages.isSuccess && rows.length === 0 && !pages.hasNextPage && (
            <div className="event-empty">
              <CalendarDays size={22} strokeWidth={1.7} aria-hidden="true" />
              <h2>No events this season</h2>
              <p>Create an event to start adding its rounds.</p>
            </div>
          )}
          {rows.length > 0 && (
            <ul className="event-list" aria-label="Events this season">
              {rows.map((event) => (
                <li key={event.id}>
                  <Link className="event-list-row" to={eventPath(event.id)}>
                    <div>
                      <strong>{event.name}</strong>
                      <p>{eventTypes[event.type]}</p>
                    </div>
                    <EventStatusLabel status={event.status} />
                    <ArrowRight
                      size={17}
                      className="event-list-arrow"
                      aria-hidden="true"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {pages.hasNextPage && (
            <button
              className="text-link event-load-link"
              type="button"
              disabled={pages.isFetching}
              onClick={() => void pages.fetchNextPage()}
            >
              {pages.isFetchingNextPage
                ? "Loading events…"
                : pages.isFetchNextPageError
                  ? "Retry loading more events"
                  : "Load more events"}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function NewEvent({
  uid,
  events,
  active,
}: {
  uid: string;
  events: EventRepository;
  active: ActiveSeason | null;
}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  return (
    <section className="event-new" aria-labelledby="new-event-title">
      <BackToEvents />
      <header className="event-heading">
        <h1 className="event-title" id="new-event-title">
          New event
        </h1>
      </header>
      {active ? (
        <EventForm
          save={async (id, values) => {
            await events.saveEvent(uid, id, active.id, values, null);
            await client.invalidateQueries({ queryKey: eventsKey(uid) });
            void navigate(eventPath(id), { replace: true });
          }}
          cancel={() => void navigate(eventsPath)}
        />
      ) : (
        <p role="status">Event setup opens when a season is active.</p>
      )}
    </section>
  );
}

function EventDetail({
  uid,
  courses,
  events,
  active,
}: {
  uid: string;
  courses: CourseLibrary;
  events: EventRepository;
  active: ActiveSeason | null;
}) {
  const id = eventIdSchema.safeParse(useParams().eventId);
  const detail = useQuery({
    queryKey: [...eventsKey(uid), "detail", id.data],
    queryFn: () => events.getEvent(eventIdSchema.parse(id.data)),
    enabled: id.success,
  });
  return (
    <>
      <BackToEvents />
      {id.success && detail.isPending ? (
        <p className="event-empty" role="status">
          Loading event…
        </p>
      ) : detail.isError ? (
        <EventLoadError retry={() => void detail.refetch()}>
          This event couldn’t be loaded.
        </EventLoadError>
      ) : detail.data ? (
        <EventSetup
          key={detail.data.id}
          event={detail.data}
          uid={uid}
          courses={courses}
          events={events}
          active={active?.id === detail.data.seasonId ? active : null}
        />
      ) : (
        <h1 className="event-title">Event unavailable</h1>
      )}
    </>
  );
}

function EventSetup({
  event,
  uid,
  courses,
  events,
  active,
}: {
  event: GolfEvent;
  uid: string;
  courses: CourseLibrary;
  events: EventRepository;
  active: ActiveSeason | null;
}) {
  const client = useQueryClient();
  const [rename, setRename] = useState<GolfEvent | null>(null);
  const [roundEditor, setRoundEditor] = useState<GolfEventRound | "new" | null>(
    null,
  );
  const [roundSaved, setRoundSaved] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const scheduleTitle = useRef<HTMLHeadingElement>(null);
  const scheduleKey = [...eventsKey(uid), "rounds", event.id];
  const rounds = useInfiniteQuery({
    queryKey: scheduleKey,
    queryFn: ({ pageParam }) => events.listRounds(event.id, pageParam),
    initialPageParam: null as EventRoundCursor | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const schedule = rounds.data?.pages.flatMap((page) => page.records) ?? [];
  const nextSequence = (schedule.at(-1)?.sequence ?? 0) + 1;
  const waitingForSchedule =
    roundSaved && (rounds.isFetching || rounds.isPaused || rounds.isError);
  const editable = active && event.status === "open";
  const refresh = () => client.invalidateQueries({ queryKey: eventsKey(uid) });
  function finishRename() {
    setRename(null);
    title.current?.focus();
  }
  function finishRound() {
    setRoundEditor(null);
    scheduleTitle.current?.focus();
  }

  return (
    <section aria-labelledby="event-title">
      <header className="event-heading">
        <div>
          <p className="event-eyebrow">{eventTypes[event.type]}</p>
          <h1
            className="event-title"
            id="event-title"
            ref={title}
            tabIndex={-1}
          >
            {event.name}
          </h1>
          <p className="event-subtitle">Individual stroke play</p>
        </div>
        {editable && !rename && !roundEditor && (
          <button
            type="button"
            className="button button-primary"
            disabled={waitingForSchedule}
            onClick={() => {
              setRoundSaved(false);
              setRoundEditor("new");
            }}
          >
            <Plus size={17} aria-hidden="true" /> Add round
          </button>
        )}
      </header>
      {!active && (
        <p className="event-note">This event belongs to an inactive season.</p>
      )}
      {rename && editable && (
        <EventForm
          event={rename}
          save={async (id, values) => {
            await events.saveEvent(
              uid,
              id,
              event.seasonId,
              values,
              rename.updatedAt,
            );
            await refresh();
            finishRename();
          }}
          cancel={finishRename}
        />
      )}
      <div className="event-detail-grid">
        <section aria-labelledby="event-schedule-title">
          <h2
            className="event-section-title"
            id="event-schedule-title"
            ref={scheduleTitle}
            tabIndex={-1}
          >
            Round schedule
          </h2>
          {roundSaved && (
            <p className="event-hint" role="status">
              Round saved.
              {rounds.isPaused
                ? " Reconnect to refresh the schedule."
                : rounds.isFetching && " Refreshing the schedule…"}
            </p>
          )}
          {editable && roundEditor && (
            <EventRoundForm
              key={roundEditor === "new" ? "new" : roundEditor.id}
              uid={uid}
              courses={courses}
              season={active.season}
              timezone={active.timezone}
              nextSequence={
                rounds.isSuccess && !rounds.hasNextPage && nextSequence <= 999
                  ? nextSequence
                  : undefined
              }
              round={roundEditor === "new" ? null : roundEditor}
              save={async (id, values) => {
                await events.saveRound(
                  uid,
                  id,
                  event.id,
                  values,
                  roundEditor === "new" ? null : roundEditor.updatedAt,
                );
                setRoundSaved(true);
                void client.invalidateQueries({
                  queryKey: scheduleKey,
                  exact: true,
                });
                void client.invalidateQueries({
                  queryKey: [...eventsKey(uid), "setup", id],
                  exact: true,
                });
                void client.invalidateQueries({
                  queryKey: upcomingRoundsKey(uid),
                });
                finishRound();
              }}
              cancel={finishRound}
            />
          )}
          {rounds.isPending && (
            <p className="event-empty" role="status">
              Loading rounds…
            </p>
          )}
          {rounds.isError && !rounds.isFetchNextPageError && (
            <EventLoadError retry={() => void rounds.refetch()}>
              Rounds couldn’t be loaded.
            </EventLoadError>
          )}
          {rounds.data?.pages.some((page) => page.invalidCount) && (
            <p className="identity-error event-message" role="alert">
              Some rounds couldn’t be read.
            </p>
          )}
          {rounds.isSuccess &&
            schedule.length === 0 &&
            !rounds.hasNextPage &&
            !roundEditor && (
              <div className="event-empty">
                <h3>No rounds scheduled</h3>
                <p>Choose a date and a tee for each round.</p>
              </div>
            )}
          {schedule.length > 0 && (
            <ul className="event-schedule" aria-label="Scheduled rounds">
              {schedule.map((round) => (
                <li key={round.id} className="event-round">
                  <article aria-labelledby={`event-round-${round.id}`}>
                    <div className="event-round-main">
                      <div>
                        <h3 id={`event-round-${round.id}`}>
                          Round {round.sequence}
                        </h3>
                        <GolfDate value={round.playedOn} />
                      </div>
                      <TeeDescription snapshot={round.courseSnapshot} />
                      <EventStatusLabel status={round.status} />
                    </div>
                    <div className="event-round-controls">
                      <Link
                        className="text-link"
                        to={roundEntriesPath(event.id, round.id)}
                      >
                        {event.type === "tournament"
                          ? round.setupLockedAt === null
                            ? "Assign players"
                            : "Lineup & scores"
                          : "Round entries"}{" "}
                        <span className="sr-only">
                          Round {round.sequence} entries
                        </span>
                        <ArrowRight size={15} aria-hidden="true" />
                      </Link>
                      {editable && !rename && !roundEditor && (
                        <details className="round-management">
                          <summary>
                            Manage round{" "}
                            <ChevronDown size={16} aria-hidden="true" />
                          </summary>
                          {round.status === "open" &&
                            round.setupLockedAt === null && (
                              <button
                                type="button"
                                className="text-link"
                                disabled={waitingForSchedule}
                                onClick={() => {
                                  setRoundSaved(false);
                                  setRoundEditor(round);
                                }}
                              >
                                Edit round
                              </button>
                            )}
                          <EventStatusActions
                            label="round"
                            status={round.status}
                            update={async (status) => {
                              await events.setStatus(
                                { kind: "round", id: round.id },
                                status,
                                round.updatedAt,
                              );
                              await refresh();
                            }}
                          />
                        </details>
                      )}
                    </div>
                  </article>
                </li>
              ))}
            </ul>
          )}
          {rounds.hasNextPage && (
            <button
              className="text-link event-load-link"
              disabled={rounds.isFetching}
              type="button"
              onClick={() => void rounds.fetchNextPage()}
            >
              {rounds.isFetchingNextPage
                ? "Loading rounds…"
                : rounds.isFetchNextPageError
                  ? "Retry loading more rounds"
                  : "Load more rounds"}
            </button>
          )}
        </section>
        <section
          aria-labelledby="event-settings-title"
          className="event-settings"
        >
          <h2 className="event-section-title" id="event-settings-title">
            Event settings
          </h2>
          <div className="event-settings-panel">
            <div className="event-settings-row">
              <span>Status</span>
              <EventStatusLabel status={event.status} />
            </div>
            {active && !rename && !roundEditor && (
              <>
                {editable && (
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => setRename(event)}
                  >
                    Edit event name
                  </button>
                )}
                <EventStatusActions
                  key={event.id}
                  label="event"
                  status={event.status}
                  update={async (status) => {
                    await events.setStatus(
                      { kind: "event", id: event.id },
                      status,
                      event.updatedAt,
                    );
                    await refresh();
                  }}
                />
              </>
            )}
          </div>
        </section>
      </div>
    </section>
  );
}
