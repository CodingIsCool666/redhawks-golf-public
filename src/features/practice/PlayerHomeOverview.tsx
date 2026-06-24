import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import type { DrillAssignments } from "../../application/golf/assignments";
import type { PlayerRankingReader } from "../../application/golf/playerRanking";
import type {
  EventRepository,
  OfficialRoundRepository,
  PracticeRepository,
} from "../../application/golf/repositories";
import practiceGreen from "../../assets/practice-green.webp";
import { golfMetrics } from "../../domain/golf/metrics";
import { localGolfDate } from "../../domain/golf/values";
import { assignmentDate } from "../drills/assignmentPresentation";
import { playerPracticePath } from "../drills/playerDrillPaths";
import {
  practiceQueryScope,
  readReleasedAssignment,
} from "../drills/playerDrillWorkspace";
import { PlayerSeasonRanking } from "../rankings/PlayerSeasonRanking";
import { usePracticeHistory } from "./PracticeHistory";
import { GolfDate } from "./ScorecardSummary";
import { formatMetric } from "./measureDisplay";
import { officialRoundKey } from "./practiceQueryKeys";
import { readUpcomingRound } from "./upcomingRound";
import { useScoringHistory } from "./useScoringHistory";
import "./playerHome.css";

type SeasonContext = { uid: string; seasonId: string; timeZone: string };

export function PlayerHomeOverview({
  uid,
  seasonId,
  timeZone,
  assignments,
  events,
  official,
  practice,
  ranking,
  routeKey,
}: SeasonContext & {
  assignments: DrillAssignments;
  events: EventRepository;
  official: OfficialRoundRepository;
  practice: PracticeRepository;
  ranking: PlayerRankingReader;
  routeKey: string;
}) {
  return (
    <div className="player-home-overview">
      <div className="player-home-columns">
        <HomePractice uid={uid} seasonId={seasonId} assignments={assignments} />
        <HomeUpcomingRound
          uid={uid}
          seasonId={seasonId}
          timeZone={timeZone}
          official={official}
        />
      </div>
      <div className="player-home-columns">
        <HomeRecentPractice uid={uid} seasonId={seasonId} practice={practice} />
        <div className="home-card home-season-summary">
          <HomeTournamentScoring
            uid={uid}
            seasonId={seasonId}
            official={official}
            events={events}
            practice={practice}
          />
          <div className="home-season-ranking">
            <PlayerSeasonRanking
              key={routeKey}
              uid={uid}
              seasonId={seasonId}
              timeZone={timeZone}
              reader={ranking}
            />
            <Link className="text-link" to="/player/team">
              Team standings <ChevronRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

function HomePractice({
  uid,
  seasonId,
  assignments,
}: Omit<SeasonContext, "timeZone"> & { assignments: DrillAssignments }) {
  const preview = useQuery({
    queryKey: [...practiceQueryScope(uid, seasonId), "home-assignment"],
    queryFn: async () => {
      const page = await assignments.listPlayerLinks(uid, seasonId, null);
      const candidates = page.records
        .filter((link) => link.status === "active")
        .slice(0, 3);
      for (const link of candidates) {
        const assignment = await readReleasedAssignment(
          assignments,
          link,
          seasonId,
        );
        if (assignment?.status === "active") return assignment;
      }
      return null;
    },
    retry: false,
    refetchOnMount: "always",
  });
  const assignment = preview.isSuccess ? preview.data : null;

  return (
    <section className="home-practice" aria-labelledby="home-practice-title">
      <div className="home-practice-content">
        <h2 id="home-practice-title">Practice</h2>
        {assignment && (
          <p className="home-practice-drill">{assignment.title}</p>
        )}
        <p>
          {assignment ? (
            <>
              {assignment.requiredSessions}{" "}
              {assignment.requiredSessions === 1 ? "session" : "sessions"}
              {assignment.dueOn && (
                <>
                  {" "}
                  · Due{" "}
                  <time dateTime={assignment.dueOn}>
                    {assignmentDate(assignment.dueOn)}
                  </time>
                </>
              )}
            </>
          ) : (
            "Coach assignments and drills"
          )}
        </p>
        <Link className="button home-practice-action" to={playerPracticePath}>
          Open practice <ArrowRight size={18} aria-hidden="true" />
        </Link>
      </div>
      <div className="home-practice-picture">
        <img src={practiceGreen} width="1104" height="736" alt="" />
      </div>
    </section>
  );
}

function HomeUpcomingRound({
  uid,
  seasonId,
  timeZone,
  official,
}: SeasonContext & { official: OfficialRoundRepository }) {
  const today = localGolfDate(new Date(), timeZone);
  const upcoming = useQuery({
    queryKey: [...officialRoundKey(uid), "upcoming", seasonId, today],
    queryFn: () => readUpcomingRound(official, uid, seasonId, today),
    retry: false,
    refetchOnMount: "always",
  });
  const round =
    upcoming.isSuccess && upcoming.data.status === "scheduled"
      ? upcoming.data.round
      : null;
  const date = round ? new Date(round.slot.playedOn + "T00:00:00Z") : null;
  const month = date
    ? new Intl.DateTimeFormat("en-US", {
        month: "short",
        timeZone: "UTC",
      }).format(date)
    : null;
  return (
    <section
      className="home-card home-upcoming"
      aria-labelledby="home-upcoming-title"
    >
      <header>
        <h2 id="home-upcoming-title">Next assigned round</h2>
      </header>
      {upcoming.isPending && (
        <p className="entry-hint" role="status">
          {upcoming.isPaused
            ? "Reconnect to check upcoming rounds."
            : "Checking for upcoming rounds…"}
        </p>
      )}
      {upcoming.isError && (
        <p className="entry-hint" role="alert">
          The upcoming round couldn’t be loaded.{" "}
          <button className="text-link" onClick={() => void upcoming.refetch()}>
            Try again
          </button>
        </p>
      )}
      {upcoming.data?.status === "empty" && !upcoming.isError && (
        <p className="entry-hint">You have no upcoming assigned rounds.</p>
      )}
      {upcoming.data?.status === "review" && !upcoming.isError && (
        <p className="entry-hint">Open Rounds to review your assignments.</p>
      )}
      {round && date && (
        <Link
          className="home-next-round"
          to={"/player/rounds/" + round.slot.id}
        >
          <time
            className="home-round-date"
            dateTime={round.slot.playedOn}
            aria-label={date.toLocaleDateString("en-US", {
              dateStyle: "long",
              timeZone: "UTC",
            })}
          >
            <span>{month}</span>
            <strong>{date.getUTCDate()}</strong>
          </time>
          <span className="home-event-name">
            <strong>{round.event.name}</strong>
            <small>
              {round.slot.courseSnapshot.courseName} ·{" "}
              {round.slot.courseSnapshot.length} holes
            </small>
          </span>
          <ChevronRight size={18} aria-hidden="true" />
        </Link>
      )}
      <Link className="text-link" to="/player/rounds">
        All rounds <ChevronRight size={16} aria-hidden="true" />
      </Link>
    </section>
  );
}

function HomeRecentPractice({
  uid,
  seasonId,
  practice,
}: Omit<SeasonContext, "timeZone"> & { practice: PracticeRepository }) {
  const history = usePracticeHistory(uid, seasonId, practice);
  const recent = (history.data?.pages[0]?.records ?? []).slice(0, 3);
  return (
    <section
      className="home-card home-recent"
      aria-labelledby="home-recent-title"
    >
      <header className="home-card-header">
        <h2 id="home-recent-title">Recent practice scores</h2>
        <Link className="text-link" to="/player/rounds">
          Round history <ChevronRight size={16} aria-hidden="true" />
        </Link>
      </header>
      {history.isPending && (
        <p className="entry-hint" role="status">
          {history.isPaused
            ? "Reconnect to check scores."
            : "Loading your recent scores…"}
        </p>
      )}
      {history.isError && !history.isFetchNextPageError && (
        <p className="entry-hint" role="alert">
          Recent scores couldn’t be loaded.{" "}
          <button className="text-link" onClick={() => void history.refetch()}>
            Try again
          </button>
        </p>
      )}
      {!!history.data?.pages[0]?.invalidCount && (
        <p className="entry-hint" role="alert">
          Some practice scores need review.
        </p>
      )}
      {history.isSuccess &&
        recent.length === 0 &&
        history.data.pages[0]?.invalidCount === 0 && (
          <p className="entry-hint">
            Your saved practice scores will appear here.
          </p>
        )}
      {recent.length > 0 && (
        <ul className="home-score-list">
          {recent.map((round) => (
            <li key={round.id}>
              <Link to={"/player/rounds/" + round.id}>
                <span>
                  <strong>{round.courseSnapshot.courseName}</strong>
                  <small>
                    <GolfDate value={round.playedOn} /> ·{" "}
                    {round.courseSnapshot.length} holes
                  </small>
                </span>
                <strong
                  className="home-score"
                  aria-label={round.result.grossScore + " strokes"}
                >
                  {round.result.grossScore}
                </strong>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function HomeTournamentScoring({
  uid,
  seasonId,
  practice,
  official,
  events,
}: Omit<SeasonContext, "timeZone"> & {
  practice: PracticeRepository;
  official: OfficialRoundRepository;
  events: EventRepository;
}) {
  const history = useScoringHistory({
    uid,
    seasonId,
    kind: "tournament",
    length: 18,
    playerId: uid,
    practice,
    official,
    events,
  });
  const metrics = golfMetrics(history.records, {
    seasonId,
    kind: "tournament",
    length: 18,
    eligibleEventRoundIds: history.eligibleEventRoundIds,
  });
  const needsReview =
    history.invalidCount > 0 || history.details.unavailable > 0;
  return (
    <section aria-labelledby="home-tournament-title">
      <header className="home-card-header">
        <h2 id="home-tournament-title">18-hole tournaments</h2>
        <Link className="text-link" to="/player/stats">
          My stats <ChevronRight size={16} aria-hidden="true" />
        </Link>
      </header>
      {history.isPending && (
        <p className="entry-hint" role="status">
          Checking tournament scores…
        </p>
      )}
      {history.isError && (
        <p className="entry-hint" role="alert">
          Tournament scores couldn’t be loaded.{" "}
          <button className="text-link" onClick={history.refresh}>
            Try again
          </button>
        </p>
      )}
      {history.isReady &&
        (needsReview ? (
          <p className="entry-hint" role="status">
            Some tournament scores need review.
          </p>
        ) : metrics.scoringAverage.value !== null ? (
          <div className="home-tournament-average">
            <strong>{formatMetric(metrics.scoringAverage)}</strong>
            <span>
              {history.hasNextPage
                ? "Average of loaded results"
                : "Season scoring average"}
              <small>
                {metrics.roundCount} confirmed{" "}
                {metrics.roundCount === 1 ? "round" : "rounds"}
              </small>
            </span>
          </div>
        ) : (
          <p className="entry-hint">
            {history.hasNextPage
              ? "Open My stats to check earlier results."
              : "Your coach-confirmed scores will appear here."}
          </p>
        ))}
    </section>
  );
}
