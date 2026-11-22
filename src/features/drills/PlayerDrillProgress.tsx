import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { DrillResults } from "../../application/golf/drillResults";
import type { DrillAssignment } from "../../domain/golf/drillAssignment";
import {
  bestDrillSession,
  chronologicalDrillSessions,
  drillAssignmentProgress,
  isLateDrillSession,
  meetsDrillTarget,
  type DrillSeries,
} from "../../domain/golf/drillProgress";
import type { DrillResult } from "../../domain/golf/drillResult";
import { assignmentDate } from "./assignmentPresentation";
import { sessionScore } from "./drillPresentation";
import { playerSessionPath } from "./playerDrillPaths";
import { playerProgressQuery } from "./playerDrillWorkspace";
import { playerPlanLine, practiceWeek } from "../../domain/golf/practicePlan";
import "./drillProgress.css";

export function SavedAssignmentProgress({
  assignment,
  session,
  from,
  through,
  results,
}: {
  assignment: DrillAssignment;
  session: DrillResult;
  from: string;
  through: string;
  results: DrillResults;
}) {
  const read = useQuery(
    playerProgressQuery(
      results,
      session.playerId,
      session.seasonId,
      session.versionId,
    ),
  );
  if (read.isFetching || read.isPending)
    return (
      <p role="status">
        {read.isPaused
          ? "Reconnect to check assignment credit."
          : "Checking assignment credit…"}
      </p>
    );
  const line =
    read.isSuccess &&
    !read.data.truncated &&
    !read.data.invalidCount &&
    read.data.records.some(
      (item) =>
        item.id === session.id &&
        item.revision === session.revision &&
        item.assignmentId === assignment.id,
    )
      ? playerPlanLine(
          assignment,
          read.data.records,
          session.playerId,
          from,
          practiceWeek(through),
        )
      : null;
  if (!line)
    return (
      <p role="alert">
        Progress unavailable.{" "}
        <button className="text-link" onClick={() => void read.refetch()}>
          Try again
        </button>
      </p>
    );
  return (
    <p className="saved-practice-credit" role="status">
      <strong>
        {line.credit} of {assignment.requiredSessions} on time
      </strong>
      {line.complete && " · Complete"}
      {isLateDrillSession(session, assignment) && " · This session was late"}
      {meetsDrillTarget(session, assignment) && " · Target met"}
    </p>
  );
}

export function PlayerDrillProgress({
  uid,
  series,
  assignment,
  from,
  through,
  results,
}: {
  uid: string;
  series: DrillSeries;
  assignment: DrillAssignment | null;
  from: string;
  through: string;
  results: DrillResults;
}) {
  const progress = useQuery({
    ...playerProgressQuery(results, uid, series.seasonId, series.versionId),
    refetchOnMount: "always",
  });
  const reviewed = progress.isSuccess
    ? chronologicalDrillSessions(progress.data.records, series, {
        from,
        through,
      })
    : null;
  const assigned =
    assignment && reviewed
      ? drillAssignmentProgress(assignment, reviewed.sessions)
      : null;
  const needsReview = Boolean(
    progress.data?.truncated ||
    progress.data?.invalidCount ||
    reviewed?.invalidCount ||
    assigned?.invalidCount,
  );
  return (
    <section
      className="drill-progress"
      aria-labelledby="drill-progress-heading"
    >
      <div className="drill-progress-heading">
        <h2 id="drill-progress-heading">Your progress</h2>
        <span>This season</span>
      </div>
      {progress.isPending && <p role="status">Loading your sessions…</p>}
      {(progress.isError || needsReview) && (
        <div className="drill-query-note">
          <p role="alert">
            {progress.isError
              ? "Your practice progress couldn’t be loaded."
              : "Some sessions need review before progress can be shown."}
          </p>
          {assignment && (
            <p>
              {assignment.requiredSessions}{" "}
              {assignment.requiredSessions === 1 ? "session" : "sessions"}{" "}
              required.
            </p>
          )}
          <button
            className="text-link"
            disabled={progress.isFetching}
            onClick={() => void progress.refetch()}
          >
            Try again
          </button>
        </div>
      )}
      {assignment && assigned && !needsReview && (
        <div className="drill-completion-meter">
          <p>
            <strong>{assigned.onTime}</strong> of {assignment.requiredSessions}{" "}
            on-time sessions
          </p>
          <progress
            aria-label="On-time assignment completion"
            value={assigned.completionPercent}
            max={100}
          />
          <div className="drill-completion-details">
            {assigned.complete ? (
              <span className="drill-complete">Complete</span>
            ) : (
              assigned.sessions.length === 0 && <span>Not started</span>
            )}
            {assigned.late > 0 && (
              <span>
                {assigned.late} late{" "}
                {assigned.late === 1 ? "session" : "sessions"}
              </span>
            )}
            {assigned.targetHits !== null && assigned.sessions.length > 0 && (
              <span>
                Target met in {assigned.targetHits} of{" "}
                {assigned.sessions.length}{" "}
                {assigned.sessions.length === 1 ? "session" : "sessions"}
              </span>
            )}
          </div>
        </div>
      )}
      {reviewed && !needsReview && (
        <VersionSessionHistory
          sessions={reviewed.sessions}
          assignment={assignment}
          key={series.versionId}
        />
      )}
    </section>
  );
}

function VersionSessionHistory({
  sessions,
  assignment,
}: {
  sessions: readonly DrillResult[];
  assignment: DrillAssignment | null;
}) {
  const [visible, setVisible] = useState(5);
  const latest = sessions.at(0);
  const best = bestDrillSession(sessions);
  if (!latest || !best)
    return <p className="muted">No sessions for this version this season.</p>;

  return (
    <>
      <dl className="drill-score-comparison">
        <div>
          <dt>Latest</dt>
          <dd>
            <strong>{sessionScore(latest)}</strong>
            <time dateTime={latest.performedOn}>
              {assignmentDate(latest.performedOn)}
            </time>
          </dd>
        </div>
        <div>
          <dt>Personal best</dt>
          <dd>
            <strong>{sessionScore(best)}</strong>
            <time dateTime={best.performedOn}>
              {assignmentDate(best.performedOn)}
            </time>
          </dd>
        </div>
      </dl>
      <h3 className="drill-session-history-heading">Session history</h3>
      <ul className="drill-session-history">
        {sessions.slice(0, visible).map((session) => (
          <li key={session.id}>
            <Link to={playerSessionPath(session.id)}>
              <span>
                <time dateTime={session.performedOn}>
                  {assignmentDate(session.performedOn)}
                </time>
                <small>
                  {!session.assignmentId
                    ? "Voluntary"
                    : !assignment
                      ? "Assigned"
                      : assignment.id === session.assignmentId
                        ? "This assignment"
                        : "Other assignment"}
                </small>
              </span>
              <strong>{sessionScore(session)}</strong>
              {assignment && isLateDrillSession(session, assignment) && (
                <small className="drill-late">Late</small>
              )}
              <ChevronRight size={16} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
      {visible < sessions.length && (
        <button className="text-link" onClick={() => setVisible(visible + 10)}>
          Show more sessions
        </button>
      )}
    </>
  );
}
