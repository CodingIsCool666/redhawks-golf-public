import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import practiceGreen from "../../assets/practice-green.webp";
import type { DrillAssignment } from "../../domain/golf/drillAssignment";
import { assignmentDate } from "../drills/assignmentPresentation";
import "./playerHome.css";

export function HomePracticeCard({
  assignment,
  to,
}: {
  assignment: Pick<
    DrillAssignment,
    "title" | "requiredSessions" | "dueOn"
  > | null;
  to: string;
}) {
  return (
    <section className="home-practice" aria-labelledby="home-practice-title">
      <div className="home-practice-content">
        <h2 id="home-practice-title">Practice</h2>
        {assignment && (
          <p className="home-practice-drill">{assignment.title}</p>
        )}
        <p>
          {assignment ? (
            <>
              {assignment.requiredSessions}{" "}
              {assignment.requiredSessions === 1 ? "session" : "sessions"}
              {assignment.dueOn && (
                <>
                  {" "}
                  · Due{" "}
                  <time dateTime={assignment.dueOn}>
                    {assignmentDate(assignment.dueOn)}
                  </time>
                </>
              )}
            </>
          ) : (
            "Coach assignments and drills"
          )}
        </p>
        <Link className="button home-practice-action" to={to}>
          Open practice <ArrowRight size={18} aria-hidden="true" />
        </Link>
      </div>
      <div className="home-practice-picture">
        <img src={practiceGreen} width="1104" height="736" alt="" />
      </div>
    </section>
  );
}
