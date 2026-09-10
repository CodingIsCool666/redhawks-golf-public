import { NavLink } from "react-router-dom";
import { assignmentsPath, drillLibraryPath } from "./assignmentPaths";
import "./practiceNavigation.css";

export function CoachPracticeNav() {
  return (
    <nav className="practice-view-nav" aria-label="Practice views">
      <NavLink to={drillLibraryPath} end>
        Drill library
      </NavLink>
      <NavLink to={assignmentsPath} end>
        Assignments
      </NavLink>
      <NavLink to={drillLibraryPath + "/tour"} end>
        Tour stats
      </NavLink>
    </nav>
  );
}
