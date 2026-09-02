import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import type { Drill } from "../../domain/golf/drill";
import { drillCategoryLabels } from "./drillPresentation";
import "./practiceSkillTile.css";

export function PracticeSkillTile({
  category,
  libraryPath,
  summary,
  onOpen,
}: {
  category: Drill["category"];
  libraryPath: string;
  summary?: string;
  onOpen?: () => void;
}) {
  const skill = drillCategoryLabels[category];
  return (
    <Link
      className="practice-skill-tile"
      to={`${libraryPath}?skill=${category}`}
      onClick={onOpen}
    >
      <span
        className="practice-skill-photo"
        data-skill={category}
        aria-hidden="true"
      />
      {summary ? (
        <>
          <strong>{skill}</strong>
          <span>{summary}</span>
        </>
      ) : (
        <>
          <strong>{skill} drills</strong>
          <ChevronRight size={16} aria-hidden="true" />
        </>
      )}
    </Link>
  );
}
