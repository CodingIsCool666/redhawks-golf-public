import { useState } from "react";
import { Link } from "react-router-dom";
import type {
  EventRepository,
  OfficialRoundRepository,
  PracticeRepository,
} from "../../application/golf/repositories";
import { golfMetrics } from "../../domain/golf/metrics";
import type { Metric } from "../../domain/golf/metrics";
import { usePracticeHistory } from "./PracticeHistory";
import { GolfDate } from "./ScorecardSummary";
import { useScoringHistory } from "./useScoringHistory";
import type { ScoringKind } from "./useScoringHistory";

export function formatMetric(metric: Metric) {
  return metric.value === null
    ? "—"
    : metric.value.toFixed(1) + (metric.unit === "percent" ? "%" : "");
}

export function RoundStats({
  uid,
  seasonId,
  rounds,
  official,
  events,
  playerId = uid,
  initialKind = "tournament",
  initialLength = 18,
}: {
  uid: string;
  seasonId: string;
  rounds: PracticeRepository;
  official: OfficialRoundRepository;
  events: EventRepository;
  playerId?: string;
  initialKind?: ScoringKind;
  initialLength?: 9 | 18;
}) {
  const [kind, setKind] = useState<ScoringKind>(initialKind);
  const [length, setLength] = useState<9 | 18>(initialLength);
  const history = useScoringHistory({
    uid,
    seasonId,
    playerId,
    kind,
    length,
    practice: rounds,
    official,
    events,
  });
  const metrics = golfMetrics(
    history.records,
    kind === "practice"
      ? { seasonId, length, kind }
      : {
          seasonId,
          length,
          kind,
          eligibleEventRoundIds: history.eligibleEventRoundIds,
        },
  );
  return (
    <section className="stats-workspace" aria-label="Round stats">
      <ScoringFilters
        kind={kind}
        setKind={setKind}
        length={length}
        setLength={setLength}
      />
      {history.isPending && <p role="status">Loading round stats…</p>}
      {history.isError && (
        <p role="alert">
          Round stats couldn’t be loaded.{" "}
          <button className="text-link" onClick={history.refresh}>
            Try again
          </button>
        </p>
      )}
      {history.isReady && (
        <>
          <ScoringNotes
            details={history.details}
            invalidCount={history.invalidCount}
            excludedDetail={metrics.excludedDetail}
          />
          <ScoringMeasures metrics={metrics} length={length} />
        </>
      )}
      {history.hasNextPage && (
        <div className="stats-load-more">
          <p>Showing stats for the rounds loaded so far.</p>
          <button
            className="button button-secondary"
            disabled={history.isFetchingNextPage}
            onClick={() => void history.fetchNextPage()}
          >
            {history.isFetchNextPageError
              ? "Retry loading earlier rounds"
              : "Load earlier rounds"}
          </button>
        </div>
      )}
    </section>
  );
}

export function ScoringFilters({
  kind,
  setKind,
  length,
  setLength,
}: {
  kind: ScoringKind;
  setKind: (kind: ScoringKind) => void;
  length: 9 | 18;
  setLength: (length: 9 | 18) => void;
}) {
  const sources = {
    practice: "Self-reported practice rounds",
    tournament: "Coach-confirmed tournament results",
    qualifier: "Coach-confirmed qualifier results",
  };
  return (
    <div className="scoring-filters">
      <div className="stats-toolbar">
        <label className="scoring-kind">
          Round type
          <select
            value={kind}
            onChange={(change) => {
              const chosen = change.target.value;
              setKind(
                chosen === "practice" || chosen === "qualifier"
                  ? chosen
                  : "tournament",
              );
            }}
          >
            <option value="tournament">Tournament</option>
            <option value="qualifier">Qualifier</option>
            <option value="practice">Practice</option>
          </select>
        </label>
        <LengthFilter length={length} setLength={setLength} />
      </div>
      <p className="entry-hint scoring-source">{sources[kind]}</p>
    </div>
  );
}

export function ScoringNotes({
  details,
  invalidCount,
  excludedDetail,
}: {
  details: ReturnType<typeof useScoringHistory>["details"];
  invalidCount: number;
  excludedDetail: ReturnType<typeof golfMetrics>["excludedDetail"];
}) {
  const unavailable = invalidCount + details.unavailable;
  const notes = [
    details.pending > 0 &&
      `${details.pending} ${details.pending === 1 ? "result awaiting" : "results awaiting"} coach confirmation`,
    details.nonCompleted > 0 &&
      `${details.nonCompleted} non-completed ${details.nonCompleted === 1 ? "result" : "results"} excluded`,
    details.cancelled > 0 &&
      `${details.cancelled} cancelled ${details.cancelled === 1 ? "round" : "rounds"} excluded`,
    unavailable > 0 &&
      `${unavailable} unreadable ${unavailable === 1 ? "round" : "rounds"} excluded`,
    excludedDetail.mismatch > 0 &&
      `${excludedDetail.mismatch} ${excludedDetail.mismatch === 1 ? "scorecard" : "scorecards"} with a different total excluded from game stats`,
    excludedDetail.invalid > 0 &&
      `${excludedDetail.invalid} unreadable ${excludedDetail.invalid === 1 ? "scorecard" : "scorecards"} excluded from game stats`,
  ].filter((note): note is string => typeof note === "string");
  if (!notes.length) return null;
  return (
    <ul
      className="scoring-notes entry-hint"
      aria-label="Rounds and scorecards excluded from stats"
    >
      {notes.map((note) => (
        <li key={note}>{note}</li>
      ))}
    </ul>
  );
}

function LengthFilter({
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

function ScoringMeasures({
  metrics,
  length,
}: {
  metrics: ReturnType<typeof golfMetrics>;
  length: 9 | 18;
}) {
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
