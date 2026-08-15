import {
  ArrowRight,
  ArrowUpRight,
  CircleDot,
  Crosshair,
  Flag,
  Map,
  Target,
} from "lucide-react";
import type { ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import type { DrillProtocol } from "../../domain/golf/drill";
import type { DrillAssignment } from "../../domain/golf/drillAssignment";
import { assignmentDate, formatDrillTarget } from "./assignmentPresentation";
import "./practiceNavigation.css";
import "./playerPractice.css";

const skillIcons = {
  putting: CircleDot,
  shortGame: Flag,
  approach: Crosshair,
  driving: ArrowUpRight,
  courseManagement: Map,
  other: Target,
};

export function PracticeBrowse({
  children,
  season,
  practicePath,
}: {
  children: ReactNode;
  season: ReactNode;
  practicePath: string;
}) {
  const { state }: { state: unknown } = useLocation();
  const removed =
    state &&
    typeof state === "object" &&
    "removed" in state &&
    state.removed === true;
  return (
    <>
      <header className="practice-hub-heading">
        <h1>Practice</h1>
        <p>{season}</p>
      </header>
      <nav className="practice-view-nav" aria-label="Practice views">
        <NavLink to={practicePath} end>
          Assignments
        </NavLink>
        <NavLink to={`${practicePath}/library`} end>
          Drill library
        </NavLink>
        <NavLink to={`${practicePath}/sessions`} end>
          Sessions
        </NavLink>
      </nav>
      {removed && (
        <p className="assignment-result" role="status">
          Session removed.
        </p>
      )}
      {children}
    </>
  );
}

export function PracticeAssignmentCard({
  assignment,
  to,
}: {
  assignment: Pick<
    DrillAssignment,
    "title" | "requiredSessions" | "dueOn" | "targetStrokes" | "targetSuccesses"
  > & { protocol: Pick<DrillProtocol, "category" | "attemptsRequired"> };
  to: string;
}) {
  const Icon = skillIcons[assignment.protocol.category];
  const hasTarget =
    assignment.targetStrokes !== null || assignment.targetSuccesses !== null;
  return (
    <Link className="practice-assignment-card" to={to}>
      <div className="practice-assignment-card-title">
        <span className="practice-skill-icon">
          <Icon size={21} aria-hidden="true" />
        </span>
        <h3>{assignment.title}</h3>
        <ArrowRight
          className="practice-assignment-arrow"
          size={20}
          aria-hidden="true"
        />
      </div>
      <dl className="practice-assignment-facts">
        <div>
          <dt>Sessions</dt>
          <dd>{assignment.requiredSessions}</dd>
        </div>
        {assignment.dueOn && (
          <div>
            <dt>Due</dt>
            <dd>
              <time dateTime={assignment.dueOn}>
                {assignmentDate(assignment.dueOn)}
              </time>
            </dd>
          </div>
        )}
        {hasTarget && (
          <div>
            <dt>Target per session</dt>
            <dd>{formatDrillTarget(assignment, assignment.protocol)}</dd>
          </div>
        )}
      </dl>
    </Link>
  );
}
