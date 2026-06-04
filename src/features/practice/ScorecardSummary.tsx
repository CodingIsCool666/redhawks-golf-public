import type { CourseSnapshot } from "../../domain/golf/course";
import { shortGameMetrics } from "../../domain/golf/metrics";
import type { PracticeDetail } from "../../domain/golf/round";
import { holeKey } from "../../domain/golf/values";
import {
  formatMetric,
  shortGameCoverage,
  shortGameLabels,
  shortGameMeasures,
} from "./measureDisplay";

const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export function GolfDate({ value }: { value: string }) {
  return (
    <time dateTime={value}>
      {dateFormat.format(new Date(value + "T00:00:00Z"))}
    </time>
  );
}

export function ScorecardSummary({
  detail,
  course,
}: {
  detail: PracticeDetail;
  course: CourseSnapshot;
}) {
  const relative =
    course.parTotal === null ? null : detail.reportedGross - course.parTotal;
  const relativeLabel =
    relative === null
      ? null
      : relative === 0
        ? "Even par"
        : (relative > 0 ? "+" : "") + relative + " to par";
  const shortGame = detail.shortGame
    ? shortGameMetrics(Object.values(detail.shortGame))
    : null;
  return (
    <div className="scorecard-summary">
      <dl className="scorecard-total">
        <div>
          <dt>Total strokes</dt>
          <dd>{detail.reportedGross}</dd>
        </div>
        {relativeLabel && (
          <div>
            <dt>Scoring</dt>
            <dd>{relativeLabel}</dd>
          </div>
        )}
      </dl>
      {detail.mode === "detailed" ? (
        <table className="practice-scorecard">
          <caption>Hole scores</caption>
          <thead>
            <tr>
              <th scope="col">Hole</th>
              <th scope="col">Par</th>
              <th scope="col">Strokes</th>
              <th scope="col">Putts</th>
            </tr>
          </thead>
          <tbody>
            {course.holeNumbers.map((number) => {
              const key = holeKey(number);
              const hole = detail.holes[key];
              return (
                <tr key={key}>
                  <th scope="row">{number}</th>
                  <td>{course.pars?.[key]}</td>
                  <td>{hole?.strokes}</td>
                  <td>{hole?.putts ?? "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <QuickSummary
          counts={detail.counts}
          hasShortGame={shortGame !== null}
        />
      )}
      {shortGame && (
        <dl className="recorded-stats" aria-label="Recorded short-game stats">
          {shortGameMeasures
            .filter((key) => shortGame[key].value !== null)
            .map((key) => (
              <div key={key}>
                <dt>{shortGameLabels[key]}</dt>
                <dd>
                  {formatMetric(shortGame[key])} ·{" "}
                  {shortGameCoverage(shortGame[key])}
                </dd>
              </div>
            ))}
        </dl>
      )}
    </div>
  );
}

function QuickSummary({
  counts,
  hasShortGame,
}: {
  counts: Extract<PracticeDetail, { mode: "quick" }>["counts"];
  hasShortGame: boolean;
}) {
  const stats = [
    {
      label: "Fairways hit",
      value: counts.firHits,
      coverage: counts.firOpportunities,
    },
    {
      label: "Greens in regulation",
      value: counts.girHits,
      coverage: counts.girRecordedHoles,
    },
    {
      label: "Putts",
      value: counts.putts,
      coverage: counts.puttingRecordedHoles,
      unit: "holes",
    },
    {
      label: "Three-putt holes",
      value: counts.threePuttHoles,
      coverage: counts.threePuttRecordedHoles,
    },
    {
      label: "Scrambles",
      value: counts.scrambleSuccesses,
      coverage: counts.scrambleOpportunities,
    },
    {
      label: "Penalty strokes",
      value: counts.penalties,
      coverage: counts.penaltyRecordedHoles,
      unit: "holes",
    },
  ].filter((item) => item.value !== null && item.coverage !== null);
  if (stats.length === 0)
    return hasShortGame ? null : <p className="entry-hint">Score only</p>;
  return (
    <dl className="recorded-stats">
      {stats.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd>
            {item.value}
            {item.unit ? " across " : " of "}
            {item.coverage}
            {item.unit ? " " + item.unit : ""}
          </dd>
        </div>
      ))}
    </dl>
  );
}
