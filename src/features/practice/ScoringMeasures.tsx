import { lazy, Suspense, useId, useState } from "react";
import { AppErrorBoundary } from "../../app/AppErrorBoundary";
import type { golfMetrics, Metric } from "../../domain/golf/metrics";
import { GolfDate } from "./ScorecardSummary";

type RoundMetrics = ReturnType<typeof golfMetrics>;
const ScoreTrendChart = lazy(() => import("./ScoreTrendChart"));

export function formatMetric(metric: Metric) {
  return metric.value === null
    ? "—"
    : metric.value.toFixed(1) + (metric.unit === "percent" ? "%" : "");
}

export function ScoringMeasures({
  metrics,
  length,
}: {
  metrics: RoundMetrics;
  length: 9 | 18;
}) {
  if (metrics.roundCount === 0)
    return (
      <p className="practice-empty" role="status">
        No {length}-hole rounds in this view.
      </p>
    );
  const best = metrics.bestRounds[0];
  return (
    <>
      <dl className="stats-ledger" aria-label="Scoring summary">
        <div>
          <dt>Scoring average</dt>
          <dd>{formatMetric(metrics.scoringAverage)}</dd>
        </div>
        <div>
          <dt>Best score</dt>
          <dd>
            {best?.gross ?? "—"}
            {best && (
              <span className="stats-ledger-detail">
                <GolfDate value={best.date} />
                <span>{best.courseName}</span>
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt>Rounds played</dt>
          <dd>{metrics.roundCount}</dd>
        </div>
      </dl>
      <p className="sr-only" role="status">
        Showing {metrics.roundCount} {length}-hole{" "}
        {metrics.roundCount === 1 ? "round" : "rounds"}
      </p>
      <div className="stats-overview">
        <section className="stats-trend" aria-labelledby="scoring-trend-title">
          <h2 id="scoring-trend-title">Scoring trend</h2>
          {metrics.trend.length > 1 ? (
            <>
              <p className="entry-hint">Strokes per round</p>
              <AppErrorBoundary
                fallback={
                  <p className="entry-hint chart-error" role="alert">
                    The chart couldn’t be loaded. See Recent scores for round
                    values.
                  </p>
                }
              >
                <Suspense
                  fallback={
                    <p className="stats-plot entry-hint" role="status">
                      Loading chart…
                    </p>
                  }
                >
                  <div className="stats-plot">
                    <ScoreTrendChart points={metrics.trend} />
                  </div>
                  <ul className="score-legend" aria-label="Chart series">
                    <li>Round score</li>
                    {metrics.trend.length >= 5 && <li>5-round average</li>}
                  </ul>
                </Suspense>
              </AppErrorBoundary>
              {metrics.improvement && (
                <p className="entry-hint trend-comparison">
                  Last five averaged {metrics.improvement.recent.toFixed(1)}{" "}
                  strokes. The previous five averaged{" "}
                  {metrics.improvement.earlier.toFixed(1)}.
                </p>
              )}
            </>
          ) : (
            <p className="entry-hint">
              A trend appears after two scores in this view.
            </p>
          )}
        </section>
        <ScoreDistribution distribution={metrics.distribution} />
      </div>
      <div className="stats-detail">
        <GameStats metrics={metrics} />
        <RecentScores points={metrics.trend} />
      </div>
    </>
  );
}

function ScoreDistribution({
  distribution,
}: {
  distribution: RoundMetrics["distribution"];
}) {
  const { counts, scoredHoles, eligibleHoles } = distribution;
  const categories = [
    ["birdiesOrBetter", "Birdies or better"],
    ["pars", "Pars"],
    ["bogeys", "Bogeys"],
    ["doublesOrWorse", "Doubles or worse"],
  ] as const;
  return (
    <section
      className="stats-distribution"
      aria-labelledby="score-distribution-title"
    >
      <h2 id="score-distribution-title">Score distribution</h2>
      {!counts ? (
        <p className="entry-hint">
          Hole-by-hole scorecards are needed for this breakdown.
        </p>
      ) : (
        <>
          <p className="entry-hint">
            {scoredHoles} of {eligibleHoles} holes have scores against par
          </p>
          <dl className="distribution-rows">
            {categories.map(([key, label]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>
                  <span className="distribution-track" aria-hidden="true">
                    <span
                      style={{
                        inlineSize: `${(counts[key] / scoredHoles) * 100}%`,
                      }}
                    />
                  </span>
                  <strong>{counts[key]}</strong>
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </section>
  );
}

function GameStats({ metrics }: { metrics: RoundMetrics }) {
  const skills = [
    { label: "Fairways hit", metric: metrics.fir, sample: "fairways" },
    { label: "Greens in regulation", metric: metrics.gir, sample: "holes" },
    {
      label: "Putts per round",
      metric: metrics.puttsPerRound,
      sample: "rounds",
    },
    {
      label: "Three-putt rate",
      metric: metrics.threePuttRate,
      sample: "holes",
    },
    {
      label: "Scrambling",
      metric: metrics.scrambling,
      sample: "missed greens",
    },
    {
      label: "Penalty strokes per round",
      metric: metrics.penaltiesPerRound,
      sample: "rounds",
    },
  ];
  return (
    <section aria-labelledby="game-stats-title">
      <h2 id="game-stats-title">Game stats</h2>
      <p className="entry-hint stats-coverage-note">From player scorecards</p>
      <dl className="skill-measures">
        {skills.map(({ label, metric, sample }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <strong>{formatMetric(metric)}</strong>
              <span>{coverage(metric, sample)}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function coverage(metric: Metric, sample: string) {
  if (sample === "missed greens" && metric.eligibleCount === 0)
    return "No scrambling opportunities";
  if (metric.coverageCount === 0) return "No sample";
  if (metric.eligibleCount === null)
    return `${metric.coverageCount} recorded ${sample}`;
  const detail = sample === "rounds" ? "with full data" : "recorded";
  return `${metric.coverageCount} of ${metric.eligibleCount} ${sample} ${detail}`;
}

function RecentScores({ points }: { points: RoundMetrics["trend"] }) {
  const [showAll, setShowAll] = useState(false);
  const tableId = useId();
  const recentCount = 8;
  const visible = (
    showAll ? points.slice() : points.slice(-recentCount)
  ).reverse();
  return (
    <section aria-labelledby="recent-scores-title">
      <h2 id="recent-scores-title">Recent scores</h2>
      <p className="entry-hint stats-coverage-note">
        The rolling average starts after five rounds
      </p>
      <table className="practice-scorecard stats-table" id={tableId}>
        <thead>
          <tr>
            <th scope="col">Played on</th>
            <th scope="col">Score</th>
            <th scope="col">5-round avg.</th>
          </tr>
        </thead>
        <tbody>
          {visible.map((point) => (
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
      {points.length > recentCount && (
        <button
          type="button"
          className="text-link more-scores"
          aria-controls={tableId}
          aria-expanded={showAll}
          onClick={() => setShowAll(!showAll)}
        >
          {showAll ? "Show latest eight" : `Show all ${points.length} scores`}
        </button>
      )}
    </section>
  );
}
