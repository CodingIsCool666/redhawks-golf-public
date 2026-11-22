import { Check, ChevronRight, Clock3, RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import {
  planSummary,
  type PlayerPlanLine,
} from "../../domain/golf/practicePlan";
import { assignmentDate, formatDrillTarget } from "./assignmentPresentation";
import { sessionScore } from "./drillPresentation";
import { playerAssignmentPath, playerPracticePath } from "./playerDrillPaths";
import { PracticeMeter, weekRange } from "./PracticeMeter";
import type { PlayerPlan } from "./usePlayerPlan";
import "./practiceSkillTile.css";

function DrillLine({
  line,
  home,
  today,
}: {
  line: PlayerPlanLine;
  home: boolean;
  today: string;
}) {
  const { assignment, credit, pastDue, complete, best, late } = line;
  const { title, protocol, dueOn, requiredSessions } = assignment;
  const hasTarget =
    assignment.targetSuccesses !== null || assignment.targetStrokes !== null;
  return (
    <li>
      <Link className="plan-drill" to={playerAssignmentPath(assignment.id)}>
        <span
          className="practice-skill-photo"
          data-skill={protocol.category}
          aria-hidden="true"
        />
        <span className="plan-drill-label">
          <strong>{title}</strong>
          <span className="plan-drill-meta">
            {dueOn ? (
              <time dateTime={dueOn}>
                {dueOn === today
                  ? "Due today"
                  : (pastDue ? "Due date passed · " : "Due ") +
                    assignmentDate(dueOn)}
              </time>
            ) : (
              "No due date"
            )}
            {best && (
              <span className="plan-score">
                Season best {sessionScore(best)}
              </span>
            )}
          </span>
          {late > 0 && <span>{late} late</span>}
        </span>
        <span className="plan-drill-count" data-complete={complete}>
          {complete && <Check size={15} strokeWidth={2.5} aria-hidden="true" />}
          <span>{credit}</span>
          <span aria-hidden="true">/</span>
          <span className="sr-only"> of </span>
          <span>{requiredSessions}</span>
          <span className="sr-only">
            {" "}
            on-time sessions{complete ? " complete" : ""}
          </span>
        </span>
        <ChevronRight className="plan-drill-go" size={17} aria-hidden="true" />
        {!home && (
          <span className="plan-terms">
            {protocol.estimatedMinutes !== null && (
              <span className="plan-duration">
                <Clock3 size={14} aria-hidden="true" />
                <span>
                  <span className="sr-only">About </span>
                  <span>{protocol.estimatedMinutes} min</span>
                  <span className="sr-only"> per session</span>
                </span>
              </span>
            )}
            {hasTarget && (
              <span>
                Target{" "}
                <strong>{formatDrillTarget(assignment, protocol)}</strong>
              </span>
            )}
          </span>
        )}
      </Link>
    </li>
  );
}

export function PlayerPlanPanel({
  plan,
  home = false,
}: {
  plan: PlayerPlan;
  home?: boolean;
}) {
  const { week, lines, ready, feed } = plan;
  const totals = planSummary(lines);
  const failed =
    plan.failed || plan.needsReview || feed.isError || plan.invalid;
  const partial = plan.more || feed.hasNextPage;
  if (!plan.plan.length && !failed && !partial && !plan.paused && !plan.pending)
    return null;
  if (!home && !plan.plan.length) return null;
  return (
    <section
      className="weekly-plan"
      aria-label={home ? "Practice plan" : "From your coach"}
    >
      <header className="plan-heading">
        <div>
          <h2>{home ? "Practice plan" : "From your coach"}</h2>
          <p>{weekRange(week)}</p>
        </div>
        {home ? (
          <Link className="text-link" to={playerPracticePath}>
            All drills <ChevronRight size={16} aria-hidden="true" />
          </Link>
        ) : (
          <button
            className="text-link"
            disabled={plan.refreshing}
            onClick={plan.refresh}
          >
            <RefreshCw size={15} aria-hidden="true" /> Refresh
          </button>
        )}
      </header>
      <div className="plan-sheet">
        {ready && totals.required > 0 && (
          <PracticeMeter
            label="On-time plan progress"
            value={totals.credit}
            total={totals.required}
          >
            <strong>
              {totals.credit} of {totals.required}{" "}
              {totals.required === 1 ? "session" : "sessions"} on time
            </strong>
            <p>{totals.logged} logged this week</p>
          </PracticeMeter>
        )}
        {!ready && (
          <div className="plan-note">
            {plan.paused ? (
              <p role="status">Reconnect to check practice progress.</p>
            ) : failed ? (
              <p role="alert">
                {plan.needsReview || plan.invalid
                  ? "Some practice records need review."
                  : "Practice progress couldn’t be loaded."}
              </p>
            ) : plan.pending ? (
              <p role="status">Checking your practice plan…</p>
            ) : (
              <p role="status">
                {home
                  ? "Open Practice for the full plan."
                  : "Load the rest of your assignments to see plan totals."}
              </p>
            )}
            {(failed || plan.paused) && (
              <button
                className="text-link"
                disabled={plan.refreshing}
                onClick={plan.refresh}
              >
                Try again
              </button>
            )}
          </div>
        )}
        {lines.length > 0 && (
          <ul aria-label="Assigned drills" className="plan-drills">
            {lines.map((line) => (
              <DrillLine
                key={line.assignment.id}
                home={home}
                line={line}
                today={week.today}
              />
            ))}
          </ul>
        )}
        {!home && plan.more && (
          <button className="text-link plan-load-more" onClick={plan.loadMore}>
            Show more drills
          </button>
        )}
      </div>
    </section>
  );
}
