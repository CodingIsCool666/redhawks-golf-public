import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import type { DrillAssignments } from "../../application/golf/assignments";
import type { PlayerRankingReader } from "../../application/golf/playerRanking";
import type {
  EventRepository,
  OfficialRoundRepository,
  PracticeRepository,
} from "../../application/golf/repositories";
import { golfMetrics } from "../../domain/golf/metrics";
import { TournamentSchedule } from "../events/TournamentSchedule";
import { playerPracticePath } from "../drills/playerDrillPaths";
import {
  practiceQueryScope,
  readReleasedAssignment,
} from "../drills/playerDrillWorkspace";
import { PlayerSeasonRanking } from "../rankings/PlayerSeasonRanking";
import { HomePracticeCard } from "./HomePracticeCard";
import { HomePracticeStats } from "./HomePracticeStats";
import { usePracticeHistory } from "./PracticeHistory";
import { RoundScore } from "./RoundScore";
import { GolfDate } from "./ScorecardSummary";
import { formatMetric } from "./measureDisplay";

import { useScoringHistory } from "./useScoringHistory";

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
  seasonName,
}: SeasonContext & {
  assignments: DrillAssignments;
  events: EventRepository;
  official: OfficialRoundRepository;
  practice: PracticeRepository;
  ranking: PlayerRankingReader;
  routeKey: string;
  seasonName: string;
}) {
  return (
    <div className="player-home-overview">
      <div className="home-feature">
        <HomePractice
          uid={uid}
          seasonId={seasonId}
          assignments={assignments}
          seasonName={seasonName}
        />
        <TournamentSchedule
          home
          uid={uid}
          seasonId={seasonId}
          timeZone={timeZone}
          seasonName={seasonName}
          official={official}
          events={events}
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
  seasonName,
}: Omit<SeasonContext, "timeZone"> & {
  assignments: DrillAssignments;
  seasonName: string;
}) {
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
  return (
    <HomePracticeCard
      seasonName={seasonName}
      assignment={preview.isSuccess ? preview.data : null}
      to={playerPracticePath}
    />
  );
}

function HomeRecentPractice({
  uid,
  seasonId,
  practice,
}: Omit<SeasonContext, "timeZone"> & { practice: PracticeRepository }) {
  const history = usePracticeHistory(uid, seasonId, practice);
  const pages = history.data?.pages ?? [];
  const loaded = pages.flatMap((page) => page.records);
  const recent = loaded.slice(0, 3);
  const invalid = pages.some((page) => page.invalidCount > 0);
  return (
    <section
      className="home-card home-recent"
      aria-labelledby="home-recent-title"
    >
      <header className="home-card-header">
        <h2 id="home-recent-title">Recent practice scores</h2>
        <Link
          className="text-link"
          to="/player/rounds"
          aria-label="Round history"
        >
          History <ChevronRight size={16} aria-hidden="true" />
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
      {invalid && (
        <p className="entry-hint" role="alert">
          Some practice scores need review.
        </p>
      )}
      {history.isSuccess &&
        recent.length === 0 &&
        !invalid &&
        !history.hasNextPage && (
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
                <RoundScore
                  gross={round.result.grossScore}
                  par={round.courseSnapshot.parTotal}
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {history.isSuccess && (
        <HomePracticeStats
          rounds={loaded}
          seasonId={seasonId}
          partial={invalid || history.hasNextPage}
        />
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
  const empty =
    history.isReady &&
    !needsReview &&
    !history.hasNextPage &&
    metrics.roundCount === 0;
  return (
    <section aria-labelledby="home-tournament-title">
      <header className="home-card-header">
        <h2 id="home-tournament-title">18-hole tournaments</h2>
        {!empty && (
          <Link className="text-link" to="/player/stats">
            My stats <ChevronRight size={16} aria-hidden="true" />
          </Link>
        )}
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
