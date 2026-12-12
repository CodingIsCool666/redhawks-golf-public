import { BookOpen, ClipboardList, Ruler, Video } from "lucide-react";
import { NavLink } from "react-router-dom";
import { assignmentsPath, drillLibraryPath } from "./assignmentPaths";
import "./practiceNavigation.css";

export function CoachPracticeNav() {
  return (
    <nav
      className="practice-view-nav coach-practice-views"
      aria-label="Practice views"
    >
      <NavLink to={drillLibraryPath} end>
        <BookOpen size={18} aria-hidden="true" />
        <span>Drill library</span>
      </NavLink>
      <NavLink to={assignmentsPath} end>
        <ClipboardList size={18} aria-hidden="true" />
        <span>Assignments</span>
      </NavLink>
      <NavLink to={drillLibraryPath + "/tour"} end>
        <Ruler size={18} aria-hidden="true" />
        <span>Tour stats</span>
      </NavLink>
      <NavLink to={drillLibraryPath + "/swing"} end>
        <Video size={18} aria-hidden="true" />
        <span>Swing review</span>
      </NavLink>
    </nav>
  );
}
