import { ChevronRight, Search, X } from "lucide-react";
import { useId, useRef, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { drillCategorySchema, type Drill } from "../../domain/golf/drill";
import { drillCategoryLabels } from "./drillPresentation";
import "./drillLibrary.css";

export function DrillDirectory({
  drills,
  complete,
  search,
  onSearchChange,
  drillPath,
  children,
}: {
  drills:
    readonly (Pick<Drill, "title" | "category"> & { id: string })[] | null;
  complete: boolean;
  search: string;
  onSearchChange: (value: string) => void;
  drillPath: (id: string) => string;
  children?: ReactNode;
}) {
  const searchId = useId();
  const searchField = useRef<HTMLInputElement>(null);
  const rows = drills ?? [];
  const terms = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const empty = complete && rows.length === 0;
  const matches = terms.length
    ? rows.filter(({ title, category }) => {
        const text = `${title} ${drillCategoryLabels[category]}`.toLowerCase();
        return terms.every((term) => text.includes(term));
      })
    : rows;

  let searchStatus = "";
  if (terms.length && drills && !empty) {
    if (matches.length) {
      const matchLabel =
        matches.length === 1 ? "matching drill" : "matching drills";
      searchStatus = `${matches.length} ${matchLabel}${complete ? "" : " loaded"}`;
    } else {
      searchStatus = complete
        ? "No drills match your search."
        : "No matches in the drills loaded so far.";
    }
  }

  return (
    <section
      className="player-practice-view practice-library"
      aria-label="Drill library"
    >
      <div className="practice-library-search" role="search">
        <label htmlFor={searchId}>Search drills</label>
        <div className="practice-library-field">
          <Search size={19} aria-hidden="true" />
          <input
            id={searchId}
            ref={searchField}
            type="search"
            value={search}
            placeholder="Drill name or skill"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => onSearchChange(event.currentTarget.value)}
          />
          {search && (
            <button
              type="button"
              aria-label="Clear drill search"
              onClick={() => {
                searchField.current?.focus();
                onSearchChange("");
              }}
            >
              <X size={18} aria-hidden="true" />
            </button>
          )}
        </div>
        <p className="practice-library-search-status" role="status">
          {searchStatus}
        </p>
      </div>
      {empty && (
        <p className="player-practice-empty">No drills are available.</p>
      )}
      {matches.length > 0 && (
        <div className="practice-skill-grid">
          {drillCategorySchema.options.map((category) => {
            const drills = matches.filter(
              (drill) => drill.category === category,
            );
            if (drills.length === 0) return null;
            return (
              <section className="practice-skill-group" key={category}>
                <header className="practice-skill-heading">
                  <span
                    className="practice-skill-photo"
                    data-skill={category}
                    aria-hidden="true"
                  />
                  <h2>{drillCategoryLabels[category]}</h2>
                </header>
                <ul className="player-practice-list">
                  {drills.map((drill) => (
                    <li key={drill.id}>
                      <Link to={drillPath(drill.id)}>
                        <span>
                          <strong>{drill.title}</strong>
                        </span>
                        <ChevronRight size={17} aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
      {children}
    </section>
  );
}
