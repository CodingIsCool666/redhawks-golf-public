import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import type {
  EventRepository,
  PracticeCursor,
} from "../../application/golf/repositories";
import type { GolfEvent, GolfEventRound } from "../../domain/golf/event";
import {
  coachSchedulePath,
  eventsPath,
  roundEntriesPath,
} from "../events/eventPaths";
import { eventsKey, upcomingRoundsKey } from "../events/eventQueryKeys";
import { GolfDate } from "./ScorecardSummary";
import type {
  PendingResultRound,
  useScoringHistory,
} from "./useScoringHistory";

type SeasonSchedule = {
  uid: string;
  events: EventRepository;
  seasonId: string;
  from: string;
  through: string;
};

type ResultReview = {
  results: ReturnType<typeof useScoringHistory>;
  selection: string;
};

export function CoachEventOverview({
  review,
  ...schedule
}: SeasonSchedule & { review: ResultReview | null }) {
  return (
    <div className="coach-event-overview">
      <NextRound {...schedule} />
      {review && <ResultsToConfirm {...review} />}
    </div>
  );
}

function NextRound({ uid, events, seasonId, from, through }: SeasonSchedule) {
  const client = useQueryClient();
  const withinSeason = from <= through;
  const schedule = useInfiniteQuery({
    queryKey: [...upcomingRoundsKey(uid), seasonId, from, through],
    enabled: withinSeason,
    initialPageParam: null as PracticeCursor | null,
    queryFn: async ({ pageParam }) => {
      const page = await events.listScheduledRounds(from, through, pageParam);
      let invalid = page.invalidCount;
      for (const round of page.records) {
        if (round.seasonId !== seasonId) {
          invalid += 1;
          continue;
        }
        if (round.status !== "open") continue;
        const event = await client.fetchQuery({
          queryKey: [...eventsKey(uid), "detail", round.eventId],
          queryFn: () => events.getEvent(round.eventId),
          staleTime: 0,
        });
        if (
          !event ||
          event.id !== round.eventId ||
          event.seasonId !== seasonId
        ) {
          invalid += 1;
        } else if (event.status === "open") {
          return { entry: { event, round }, invalid, nextCursor: null };
        }
      }
      return { entry: null, invalid, nextCursor: page.nextCursor };
    },
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const next = schedule.data?.pages.find((page) => page.entry)?.entry;
  const tournament = next?.event.type === "tournament" ? next.round : null;
  const lineup = useQuery({
    queryKey: [
      ...eventsKey(uid),
      "lineup",
      tournament?.id,
      tournament?.setupLockedAt,
    ],
    enabled: !!tournament,
    queryFn: () => (tournament ? events.getLineup(tournament.id) : null),
    refetchOnMount: "always",
  });
  const partial = schedule.data?.pages.some((page) => page.invalid > 0);

  return (
    <section className="coach-event-panel" aria-labelledby="next-round-title">
      <header className="coach-event-panel-header">
        <h2 id="next-round-title">
          {partial ? "Upcoming rounds" : "Next round"}
        </h2>
        <div className="coach-calendar-links">
          <Link className="text-link" to={coachSchedulePath}>
            Schedule
          </Link>
          <Link className="text-link" to={eventsPath}>
            All events
          </Link>
        </div>
      </header>
      {!withinSeason ? (
        <p className="coach-event-note">No upcoming rounds this season.</p>
      ) : schedule.isPending ? (
        <p className="coach-event-note" role="status">
          {schedule.isPaused
            ? "Reconnect to load the schedule."
            : "Checking the schedule…"}
        </p>
      ) : schedule.isError && !schedule.isFetchNextPageError ? (
        <div className="coach-event-note">
          <p role="alert">The schedule couldn’t be loaded.</p>
          <button className="text-link" onClick={() => void schedule.refetch()}>
            Try again
          </button>
        </div>
      ) : (
        <>
          {next && <RoundLink {...next} action="Entries" />}
          {tournament && (
            <p className="coach-event-note" role="status">
              {lineup.isError || lineup.isPaused
                ? "Lineup unavailable. Check Schedule."
                : lineup.isPending
                  ? "Checking the lineup…"
                  : lineup.data
                    ? lineup.data.displayNames.join(" · ")
                    : "Lineup not posted"}
            </p>
          )}
          {partial && (
            <p className="coach-event-note" role="alert">
              Some scheduled rounds couldn’t be read.
            </p>
          )}
          {!next && schedule.hasNextPage && (
            <button
              className="text-link coach-event-note"
              disabled={schedule.isFetchingNextPage}
              onClick={() => void schedule.fetchNextPage()}
            >
              {schedule.isFetchingNextPage
                ? "Checking later dates…"
                : schedule.isFetchNextPageError
                  ? "Retry loading later dates"
                  : "Check later dates"}
            </button>
          )}
          {!next && !partial && !schedule.hasNextPage && (
            <p className="coach-event-note">No upcoming rounds this season.</p>
          )}
        </>
      )}
    </section>
  );
}

function ResultsToConfirm({ results, selection }: ResultReview) {
  const rounds = [...results.pendingRounds].sort(
    (a, b) =>
      b.round.playedOn.localeCompare(a.round.playedOn) ||
      a.event.name.localeCompare(b.event.name, "en-US") ||
      a.round.sequence - b.round.sequence ||
      a.round.id.localeCompare(b.round.id),
  );
  const [first, ...rest] = rounds;
  const partial =
    results.hasNextPage ||
    results.invalidCount > 0 ||
    results.details.unavailable > 0;

  function renderRound({ event, round, count }: PendingResultRound) {
    return (
      <RoundLink
        key={round.id}
        event={event}
        round={round}
        action={`${count} pending`}
      />
    );
  }

  return (
    <section
      className="coach-event-panel"
      aria-labelledby="results-to-confirm-title"
    >
      <header className="coach-event-panel-header">
        <h2 id="results-to-confirm-title">Results to confirm</h2>
        <p>{selection}</p>
      </header>
      {results.isPending ||
      (results.isFetching && !results.isFetchingNextPage) ? (
        <p className="coach-event-note" role="status">
          Checking results…
        </p>
      ) : !results.isReady ? (
        <p className="coach-event-note">Results are unavailable.</p>
      ) : (
        <>
          {first ? (
            renderRound(first)
          ) : (
            <p className="coach-event-note">
              {partial
                ? "No results to confirm in loaded rounds."
                : "No results to confirm in this view."}
            </p>
          )}
          {rest.length > 0 && (
            <details className="coach-event-more">
              <summary>More rounds ({rest.length})</summary>
              {rest.map(renderRound)}
            </details>
          )}
          {first && partial && (
            <p className="coach-event-note">Counts cover loaded rounds.</p>
          )}
        </>
      )}
    </section>
  );
}

function RoundLink({
  event,
  round,
  action,
}: {
  event: GolfEvent;
  round: GolfEventRound;
  action: string;
}) {
  return (
    <Link className="coach-event-row" to={roundEntriesPath(event.id, round.id)}>
      <div className="coach-event-row-copy">
        <strong>{event.name}</strong>
        <span>
          <GolfDate value={round.playedOn} /> · Round {round.sequence} ·{" "}
          {round.courseSnapshot.length} holes
        </span>
        <span>{round.courseSnapshot.courseName}</span>
      </div>
      <span className="coach-event-row-action">
        {action} <ChevronRight size={17} aria-hidden="true" />
      </span>
    </Link>
  );
}
