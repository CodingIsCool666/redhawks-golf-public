import { useState } from "react";
import { Link } from "react-router-dom";
import type { PracticeRepository } from "../../application/golf/repositories";
import { golfMetrics } from "../../domain/golf/metrics";
import type { Metric } from "../../domain/golf/metrics";
import type { PracticeRound } from "../../domain/golf/round";
import { usePracticeHistory } from "./PracticeHistory";
import { GolfDate } from "./ScorecardSummary";

export function formatMetric(metric: Metric) {
  return metric.value === null
    ? "—"
    : metric.value.toFixed(1) + (metric.unit === "percent" ? "%" : "");
}

export function PracticeStats({
  uid,
  seasonId,
  rounds,
  playerId = uid,
  initialLength = 18,
}: {
  uid: string;
  seasonId: string;
  rounds: PracticeRepository;
  playerId?: string;
  initialLength?: 9 | 18;
}) {
  const history = usePracticeHistory(uid, seasonId, rounds, playerId);
  const [length, setLength] = useState<9 | 18>(initialLength);
  const played = history.data?.pages.flatMap((page) => page.records) ?? [];
  const malformed =
    history.data?.pages.reduce((count, page) => count + page.invalidCount, 0) ??
    0;
  return (
    <section className="stats-workspace" aria-label="Practice stats">
      <div className="stats-toolbar">
        <p>Self-reported practice rounds</p>
        <LengthFilter length={length} setLength={setLength} />
      </div>
      {history.isPending && <p role="status">Loading practice stats…</p>}
      {history.isError && (
        <p role="alert">
          Practice stats couldn’t be loaded.{" "}
          <button className="text-link" onClick={() => void history.refetch()}>
            Try again
          </button>
        </p>
      )}
      {malformed > 0 && (
        <p className="entry-hint" role="alert">
          {malformed} {malformed === 1 ? "round needs" : "rounds need"} review
          and was excluded.
        </p>
      )}
      {history.isSuccess && (
        <PracticeMeasures
          records={played}
          seasonId={seasonId}
          length={length}
        />
      )}
      {history.hasNextPage && (
        <div className="stats-load-more">
          <p>Showing stats for the rounds loaded so far.</p>
          <button
            className="button button-secondary"
            disabled={history.isFetchingNextPage}
            onClick={() => void history.fetchNextPage()}
          >
            Load earlier rounds
          </button>
        </div>
      )}
    </section>
  );
}

export function LengthFilter({
  length,
  setLength,
}: {
  length: 9 | 18;
  setLength: (length: 9 | 18) => void;
}) {
  return (
    <div className="length-filter" role="group" aria-label="Round length">
      <button
        type="button"
        aria-pressed={length === 9}
        onClick={() => setLength(9)}
      >
        9 holes
      </button>
      <button
        type="button"
        aria-pressed={length === 18}
        onClick={() => setLength(18)}
      >
        18 holes
      </button>
    </div>
  );
}

function PracticeMeasures({
  records,
  seasonId,
  length,
}: {
  records: PracticeRound[];
  seasonId: string;
  length: 9 | 18;
}) {
  const metrics = golfMetrics(records, { seasonId, length, kind: "practice" });
  if (metrics.roundCount === 0)
    return (
      <p className="practice-empty">No {length}-hole rounds in this view.</p>
    );
  const best = metrics.bestRounds[0];
  const skills = [
    { label: "Fairways hit", metric: metrics.fir },
    { label: "Greens in regulation", metric: metrics.gir },
    { label: "Putts per round", metric: metrics.puttsPerRound },
    { label: "Three-putt rate", metric: metrics.threePuttRate },
    { label: "Scrambling", metric: metrics.scrambling },
    { label: "Penalty strokes per round", metric: metrics.penaltiesPerRound },
  ];
  return (
    <>
      <dl className="stats-ledger" aria-label="Scoring summary">
        <div>
          <dt>Scoring average</dt>
          <dd>{formatMetric(metrics.scoringAverage)}</dd>
        </div>
        <div>
          <dt>Best score</dt>
          <dd>{best?.gross ?? "—"}</dd>
        </div>
        <div>
          <dt>Rounds played</dt>
          <dd>{metrics.roundCount}</dd>
        </div>
      </dl>
      <div className="stats-detail">
        <section aria-labelledby="game-stats-title">
          <h2 id="game-stats-title">Game stats</h2>
          {skills.some(({ metric }) => metric.value === null) && (
            <p className="entry-hint stats-coverage-note">
              A dash indicates there’s no usable sample yet.
            </p>
          )}
          <dl className="skill-measures">
            {skills.map(({ label, metric }) => {
              const sample = coverage(metric);
              return (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    <strong>{formatMetric(metric)}</strong>
                    {sample && <span>{sample}</span>}
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>
        <section aria-labelledby="recent-scores-title">
          <h2 id="recent-scores-title">Recent scores</h2>
          {metrics.improvement && (
            <p className="entry-hint">
              Last five averaged {metrics.improvement.recent.toFixed(1)}{" "}
              strokes. The previous five averaged{" "}
              {metrics.improvement.earlier.toFixed(1)}.
            </p>
          )}
          <table className="practice-scorecard stats-table">
            <thead>
              <tr>
                <th scope="col">Played on</th>
                <th scope="col">Score</th>
                <th scope="col">5-round avg.</th>
              </tr>
            </thead>
            <tbody>
              {metrics.trend
                .slice(-8)
                .reverse()
                .map((point) => (
                  <tr key={point.id}>
                    <th scope="row">
                      <GolfDate value={point.date} />
                    </th>
                    <td>{point.score}</td>
                    <td>{point.movingMean?.toFixed(1) ?? "—"}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </section>
      </div>
    </>
  );
}

function coverage(metric: Metric) {
  if (metric.coverageCount === 0)
    return metric.numerator === 0 && metric.unit === "percent"
      ? "No known opportunities"
      : null;
  if (metric.unit === "percent")
    return `${metric.numerator} / ${metric.denominator} recorded`;
  return `${metric.coverageCount} fully recorded ${metric.coverageCount === 1 ? "round" : "rounds"}`;
}

export function LatestPractice({
  uid,
  seasonId,
  rounds,
}: {
  uid: string;
  seasonId: string;
  rounds: PracticeRepository;
}) {
  const history = usePracticeHistory(uid, seasonId, rounds);
  const latest = history.data?.pages.flatMap((page) => page.records)[0];
  if (!latest) return null;
  return (
    <section
      className="latest-practice"
      aria-labelledby="latest-practice-title"
    >
      <div>
        <p id="latest-practice-title" className="practice-overline">
          Latest practice round
        </p>
        <Link to={"/player/rounds/" + latest.id}>
          {latest.courseSnapshot.courseName}
        </Link>
        <p>
          <GolfDate value={latest.playedOn} /> · {latest.courseSnapshot.length}{" "}
          holes
        </p>
      </div>
      <strong aria-label={latest.result.grossScore + " strokes"}>
        {latest.result.grossScore}
      </strong>
    </section>
  );
}
