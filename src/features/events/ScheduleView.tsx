import {
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronRight,
  Flag,
  Plus,
  RefreshCw,
  Video,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import {
  daysUntilRound,
  scheduleGroups,
  type ScheduleItem,
} from "../../domain/golf/schedule";
import { eventPath, eventsPath, roundEntriesPath } from "./eventPaths";
import "./schedule.css";

type ViewProps = {
  home: boolean;
  today: string;
  seasonName: string;
  items: ScheduleItem[];
  incomplete?: boolean;
  state: "loading" | "ready" | "error" | "offline";
  refreshing?: boolean;
  refresh?: () => void;
  sample?: boolean;
  coach?: boolean;
};

function formatDay(date: string, options: Intl.DateTimeFormatOptions) {
  return new Date(date + "T00:00:00Z").toLocaleDateString("en-US", {
    ...options,
    timeZone: "UTC",
  });
}

function Names({
  item,
  preview = false,
}: {
  item: ScheduleItem;
  preview?: boolean;
}) {
  if (!item.players.length)
    return (
      <p className="schedule-names">
        {item.selected ? "Team lineup not posted" : "Lineup not posted"}
      </p>
    );
  const sorted = [...item.players].sort(
    (a, b) =>
      Number(b.self) - Number(a.self) || a.name.localeCompare(b.name, "en-US"),
  );
  const names = preview ? sorted.slice(0, 5) : sorted;
  return (
    <p className="schedule-names">
      <span className="sr-only">Lineup </span>
      {names.map(({ name, self }, i) => (
        <span key={i}>
          {i > 0 ? " · " : ""}
          {self ? <strong>{name} (you)</strong> : name}
        </span>
      ))}
      {names.length < sorted.length && (
        <span> · +{sorted.length - names.length} more</span>
      )}
    </p>
  );
}

function NextTournament({
  item,
  today,
  base,
}: {
  item: ScheduleItem;
  today: string;
  base: string;
}) {
  if (!item.date) return null;
  const days = daysUntilRound(today, item.date);
  return (
    <Link
      className="next-link"
      to={
        item.scorecardId
          ? base + "/rounds/" + item.scorecardId
          : base + "/schedule"
      }
    >
      <div>
        <strong>{item.name}</strong>
        <p>
          <time dateTime={item.date}>
            {formatDay(item.date, {
              weekday: "short",
              month: "short",
              day: "numeric",
            })}
          </time>{" "}
          · {item.holes} holes
        </p>
        <p>{item.course}</p>
      </div>
      <span className="next-count">
        {days === 0 ? (
          <b>Today</b>
        ) : (
          <>
            <strong>{days}</strong>
            {days === 1 ? "day" : "days"}
          </>
        )}
      </span>
    </Link>
  );
}

function TournamentList({
  items,
  base,
  compact = false,
  past = false,
  coach = false,
}: {
  items: ScheduleItem[];
  base: string;
  compact?: boolean;
  past?: boolean;
  coach?: boolean;
}) {
  return (
    <ul className="schedule-list">
      {items.map((item) => (
        <li
          key={item.id}
          className="schedule-row"
          data-selected={item.selected}
          data-cancelled={item.status === "cancelled"}
        >
          {item.date ? (
            <time dateTime={item.date} className="schedule-date">
              <span>{formatDay(item.date, { month: "short" })}</span>
              <b>{formatDay(item.date, { day: "numeric" })}</b>
              <span>{formatDay(item.date, { weekday: "short" })}</span>
            </time>
          ) : (
            <CalendarDays size={25} aria-hidden="true" />
          )}
          <div className="schedule-info">
            <div className="schedule-title">
              <h3>{item.name}</h3>
              {item.selected && (
                <span className="playing">
                  <Check size={14} aria-hidden="true" />
                  {past ? "Selected" : "Playing"}
                </span>
              )}
            </div>
            <p>{item.course ?? "Date and course to come"}</p>
            {!compact && item.date && (
              <p>
                Round {item.sequence} · {item.holes} holes ·{" "}
                {formatDay(item.date, { year: "numeric" })}
              </p>
            )}
            {item.status === "cancelled" ? (
              <strong className="cancelled-label">Cancelled</strong>
            ) : (
              <Names item={item} preview={compact} />
            )}
            {coach && (
              <Link
                className="text-link"
                to={
                  item.date && item.status === "open"
                    ? roundEntriesPath(item.eventId, item.id)
                    : eventPath(item.eventId)
                }
              >
                {item.date && item.status === "open"
                  ? "Manage lineup"
                  : "View event"}
                <span className="sr-only">
                  {" "}
                  for {item.name}
                  {item.sequence && " round " + item.sequence}
                </span>
                <ChevronRight size={16} aria-hidden="true" />
              </Link>
            )}
            {!coach &&
              !compact &&
              item.scorecardId &&
              item.status !== "cancelled" && (
                <Link
                  className="text-link"
                  to={base + "/rounds/" + item.scorecardId}
                >
                  My scorecard <ChevronRight size={16} aria-hidden="true" />
                </Link>
              )}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function ScheduleView({
  home,
  today,
  seasonName,
  items,
  incomplete = false,
  state,
  refresh,
  refreshing,
  sample = false,
  coach = false,
}: ViewProps) {
  const [mine, setMine] = useState(false);
  const base = sample ? "/preview/player" : "/player";
  const { upcoming, past, next } = scheduleGroups(
    mine ? items.filter((item) => item.selected) : items,
    today,
  );
  const preview = upcoming
    .filter((item) => item !== next || incomplete)
    .slice(0, 2);
  const notice =
    state === "loading" ? (
      <p role="status">Checking the schedule…</p>
    ) : state === "error" || state === "offline" || incomplete ? (
      <div className="schedule-notice" role="alert">
        <p>
          {state === "offline"
            ? "Reconnect to check the schedule."
            : state === "error"
              ? "Couldn’t load the schedule."
              : "Some dates need coach review. The schedule may be incomplete."}
        </p>
        {refresh && (
          <button
            type="button"
            className="text-link"
            disabled={refreshing}
            onClick={refresh}
          >
            Try again
          </button>
        )}
      </div>
    ) : null;
  if (home)
    return (
      <div className="home-calendar">
        <section className="next-card" aria-label="Next assigned round">
          <header>
            <h2>
              <Flag size={16} fill="currentColor" aria-hidden="true" />
              Next up
            </h2>
            <Link className="text-link" to={base + "/rounds"}>
              All rounds <ChevronRight size={15} aria-hidden="true" />
            </Link>
          </header>
          {notice ??
            (next ? (
              <>
                <NextTournament item={next} today={today} base={base} />
                <Names item={next} preview />
              </>
            ) : (
              <div className="next-empty">
                <p>
                  {upcoming.length
                    ? "No upcoming tournaments assigned to you."
                    : "No upcoming tournaments scheduled."}
                </p>
              </div>
            ))}
        </section>
        <div className="schedule-actions">
          <Link to={base + "/schedule"}>
            <CalendarDays size={20} aria-hidden="true" />
            Schedule
          </Link>
          <Link to={sample ? base + "/team" : base + "/rounds/new"}>
            {sample ? (
              <Flag size={19} aria-hidden="true" />
            ) : (
              <Plus size={20} aria-hidden="true" />
            )}
            {sample ? "Standings" : "Log a round"}
          </Link>
          <Link to={base + "/practice/swing"}>
            <Video size={20} aria-hidden="true" />
            Swing review
          </Link>
        </div>
        {state === "ready" && preview.length > 0 && (
          <section
            className="calendar-preview"
            aria-label="Tournament schedule"
          >
            <header>
              <h2>Team schedule</h2>
              <Link className="text-link" to={base + "/schedule"}>
                View all <ChevronRight size={15} aria-hidden="true" />
              </Link>
            </header>
            <TournamentList items={preview} compact base={base} />
          </section>
        )}
      </div>
    );
  return (
    <div className="season-calendar">
      <div className="calendar-toolbar">
        <Link className="text-link" to={coach ? eventsPath : base + "/home"}>
          <ArrowLeft size={17} aria-hidden="true" />
          {coach ? "All events" : "Back home"}
        </Link>
        {refresh && state === "ready" && (
          <button
            className="text-link"
            type="button"
            disabled={refreshing}
            onClick={refresh}
          >
            <RefreshCw size={16} aria-hidden="true" />
            {refreshing ? "Updating…" : "Refresh"}
          </button>
        )}
      </div>
      <header>
        <p>{seasonName}</p>
        <h1>Tournament schedule</h1>
      </header>
      {!coach && (
        <div
          role="group"
          aria-label="Filter schedule"
          className="calendar-filter"
        >
          <button aria-pressed={!mine} onClick={() => setMine(false)}>
            All tournaments
          </button>
          <button aria-pressed={mine} onClick={() => setMine(true)}>
            My tournaments
          </button>
        </div>
      )}
      {notice}
      {state === "ready" && (
        <>
          {upcoming.length > 0 && (
            <section aria-label="Upcoming tournaments">
              <h2>Upcoming</h2>
              <TournamentList items={upcoming} base={base} coach={coach} />
            </section>
          )}
          {past.length > 0 && (
            <section aria-label="Past and cancelled tournaments">
              <h2>Past & closed</h2>
              <TournamentList items={past} base={base} past coach={coach} />
            </section>
          )}
          {!incomplete && !upcoming.length && !past.length && (
            <div className="calendar-empty" role="status">
              <CalendarDays size={28} aria-hidden="true" />
              <p>
                {mine
                  ? "You haven’t been selected for a tournament this season."
                  : coach
                    ? "No tournaments scheduled this season."
                    : "Your coach hasn’t scheduled any tournaments this season."}
              </p>
              {coach && (
                <Link className="text-link" to={eventPath("new")}>
                  New event
                </Link>
              )}
              {mine && (
                <button className="text-link" onClick={() => setMine(false)}>
                  Show team schedule
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
