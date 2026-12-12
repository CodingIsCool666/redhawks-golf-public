import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  CircleDot,
  Crosshair,
  Flag,
  Map,
  Ruler,
  Target,
  Video,
} from "lucide-react";
import type { ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import type { DrillProtocol } from "../../domain/golf/drill";
import type { DrillAssignment } from "../../domain/golf/drillAssignment";
import { assignmentDate, formatDrillTarget } from "./assignmentPresentation";
import { DrillInstructions } from "./DrillInstructions";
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

export function LibraryActions({
  assignmentPath,
  children,
}: {
  assignmentPath: string | null;
  children: ReactNode;
}) {
  return (
    <div className="library-session-actions">
      {assignmentPath && (
        <Link className="button button-primary" to={assignmentPath}>
          Open assignment <ArrowRight size={17} aria-hidden="true" />
        </Link>
      )}
      {children}
    </div>
  );
}

export function PlayerDrillGuide({
  protocol,
  children,
}: {
  protocol: Pick<DrillProtocol, "setup" | "instructions">;
  children?: ReactNode;
}) {
  return (
    <div className="player-drill-guide">
      <details open className="assignment-protocol">
        <summary>
          <h2>
            How to practice <ChevronDown size={17} aria-hidden="true" />
          </h2>
        </summary>
        <DrillInstructions protocol={protocol} />
      </details>
      {children}
    </div>
  );
}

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
        <div>
          <h1>Practice</h1>
          <p>{season}</p>
        </div>
        <div className="practice-tools">
          <Link to={practicePath + "/swing"} className="text-link">
            <Video size={18} aria-hidden="true" /> Swing review
          </Link>
          <Link to={practicePath + "/tour"} className="text-link">
            <Ruler size={18} aria-hidden="true" /> Tour stats
          </Link>
        </div>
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
  > & {
    protocol: Pick<
      DrillProtocol,
      "category" | "attemptsRequired" | "estimatedMinutes"
    >;
  };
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
        <div>
          <h3>{assignment.title}</h3>
          {assignment.protocol.estimatedMinutes !== null && (
            <p>About {assignment.protocol.estimatedMinutes} min per session</p>
          )}
        </div>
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
