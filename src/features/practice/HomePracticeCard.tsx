import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import practiceDrive from "../../assets/practice-drive.webp";
import type { DrillAssignment } from "../../domain/golf/drillAssignment";
import type { PlayerPlanLine } from "../../domain/golf/practicePlan";
import { playerAssignmentPath } from "../drills/playerDrillPaths";
import { assignmentDate } from "../drills/assignmentPresentation";
import "./playerHome.css";

const dayLabel = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

export function HomePracticeCard({
  assignment,
  seasonName,
  progress,
  today,
  finished,
  overdue,
  to,
}: {
  assignment: Pick<
    DrillAssignment,
    "title" | "requiredSessions" | "dueOn"
  > | null;
  to: string;
  seasonName: string;
  progress?: PlayerPlanLine;
  today?: string;
  finished?: boolean;
  overdue?: boolean;
}) {
  return (
    <section className="home-practice" aria-labelledby="home-practice-title">
      <img src={practiceDrive} width="1160" height="1100" alt="" />
      <div className="home-practice-content">
        <h2 id="home-practice-title" className="home-practice-label">
          <span className="sr-only">Practice</span>
          <span aria-hidden="true">
            {progress
              ? "Today’s practice"
              : overdue
                ? "Past due"
                : finished
                  ? "Practice plan"
                  : seasonName +
                    " · " +
                    (assignment
                      ? "Coach assignment"
                      : today
                        ? dayLabel.format(new Date(today + "T00:00:00Z"))
                        : "Practice")}
          </span>
        </h2>
        <p className="home-practice-drill">
          {finished ? (
            "All drills complete"
          ) : assignment ? (
            assignment.title
          ) : (
            <span className="home-wordmark">
              Redhawks <em>Golf</em>
            </span>
          )}
        </p>
        {assignment && (
          <p>
            {progress && `${progress.credit} of `}
            {assignment.requiredSessions}{" "}
            {assignment.requiredSessions === 1 ? "session" : "sessions"}
            {assignment.dueOn && (
              <>
                {" "}
                · Due{" "}
                <time dateTime={assignment.dueOn}>
                  {assignment.dueOn === today
                    ? "today"
                    : assignmentDate(assignment.dueOn)}
                </time>
              </>
            )}
          </p>
        )}
        <div className="home-practice-links">
          {progress && (
            <Link
              className="button home-practice-action"
              to={playerAssignmentPath(progress.assignment.id)}
            >
              Open drill <ArrowRight size={18} aria-hidden="true" />
            </Link>
          )}
          <Link
            className={
              progress ? "home-practice-all" : "button home-practice-action"
            }
            to={to}
          >
            Open practice{" "}
            {!progress && <ArrowRight size={18} aria-hidden="true" />}
          </Link>
        </div>
      </div>
    </section>
  );
}
