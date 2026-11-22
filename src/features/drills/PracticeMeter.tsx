import { Check } from "lucide-react";
import type { ReactNode } from "react";
import type { PracticeWeek } from "../../domain/golf/practicePlan";
import { assignmentDate } from "./assignmentPresentation";
import "./practicePlan.css";

export function weekRange(week: PracticeWeek) {
  return assignmentDate(week.monday) + " – " + assignmentDate(week.sunday);
}

export function PracticeMeter({
  value,
  total,
  label,
  children,
}: {
  value: number;
  total: number;
  label: string;
  children: ReactNode;
}) {
  const complete = value === total;
  // A nearly complete plan must never say 100% with a session outstanding.
  const percent = complete
    ? 100
    : Math.min(99, Math.round((100 * value) / total));
  return (
    <div className="practice-meter">
      <div
        className="practice-dial"
        data-complete={complete}
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={value}
        aria-valuetext={value + " of " + total}
      >
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <circle cx="32" cy="32" r="28" />
          {value > 0 && (
            <circle
              cx="32"
              cy="32"
              r="28"
              pathLength="100"
              strokeDasharray="100"
              strokeDashoffset={100 - (100 * value) / total}
            />
          )}
        </svg>
        {complete ? (
          <Check size={29} strokeWidth={2.5} aria-hidden="true" />
        ) : (
          <span>{percent}%</span>
        )}
      </div>
      <div className="practice-meter-copy">{children}</div>
    </div>
  );
}
