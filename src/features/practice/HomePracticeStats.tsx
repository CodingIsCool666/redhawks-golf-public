import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import { selectCompletedRounds } from "../../domain/golf/metrics";
import type { PracticeRound } from "../../domain/golf/round";
import { GolfDate } from "./ScorecardSummary";

export function HomePracticeStats({
  rounds,
  seasonId,
  partial,
}: {
  rounds: readonly PracticeRound[];
  seasonId: string;
  partial: boolean;
}) {
  const groups = ([9, 18] as const)
    .map((length) => ({
      length,
      recent: selectCompletedRounds(rounds, {
        kind: "practice",
        seasonId,
        length,
      }).slice(-5),
    }))
    .filter(({ recent }) => recent.length > 0);

  if (!groups.length) {
    return (
      <Link
        className="text-link"
        to="/player/stats"
        state={{ practiceLength: 18 }}
      >
        View practice stats <ChevronRight size={16} aria-hidden="true" />
      </Link>
    );
  }
  return (
    <section
      className="home-practice-stats"
      aria-labelledby="practice-stats-heading"
    >
      <header>
        <h3 id="practice-stats-heading">Practice stats</h3>
        <span>{partial ? "Loaded scores" : "Latest scores"}</span>
      </header>
      {groups.map(({ length, recent }) => (
        <div key={length} className="home-stats-row">
          <Link
            to="/player/stats"
            state={{ practiceLength: length }}
            aria-describedby={"practice-scores-" + length}
          >
            {length} holes
            <span className="sr-only"> · View practice stats</span>
          </Link>
          <span id={"practice-scores-" + length} className="home-stats-scores">
            {recent.map((round, index) => (
              <span key={round.id}>
                <span className="sr-only">
                  {index === recent.length - 1 &&
                    (partial ? "Latest loaded score, " : "Latest score, ")}
                  <GolfDate value={round.playedOn} /> ·{" "}
                </span>
                {round.result.grossScore}
                <span className="sr-only"> strokes. </span>
              </span>
            ))}
          </span>
          <ChevronRight size={17} aria-hidden="true" />
        </div>
      ))}
    </section>
  );
}
