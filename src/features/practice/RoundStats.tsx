import { useRef, useState, type Ref } from "react";
import type {
  EventRepository,
  OfficialRoundRepository,
  PracticeRepository,
} from "../../application/golf/repositories";
import { golfMetrics } from "../../domain/golf/metrics";
import { recentGolfDates } from "../../domain/golf/values";
import { playerDrillLibraryPath } from "../drills/playerDrillPaths";
import { ScoringMeasures } from "./ScoringMeasures";
import { useScoringHistory } from "./useScoringHistory";
import type { ScoringKind } from "./useScoringHistory";

export type ScoringPeriod = "season" | 30 | 90;
export type ScoringSelection = {
  kind: ScoringKind;
  length: 9 | 18;
  period: ScoringPeriod;
};

export function RoundStats({
  uid,
  seasonId,
  timeZone,
  rounds,
  official,
  events,
  playerId = uid,
  initialKind = "tournament",
  initialLength = 18,
  initialPeriod = "season",
  onBrowseDrills,
  visible = true,
}: {
  uid: string;
  seasonId: string;
  timeZone: string;
  rounds: PracticeRepository;
  official: OfficialRoundRepository;
  events: EventRepository;
  playerId?: string;
  initialKind?: ScoringKind;
  initialLength?: 9 | 18;
  initialPeriod?: ScoringPeriod;
  onBrowseDrills?: (filters: ScoringSelection) => void;
  visible?: boolean;
}) {
  const [kind, setKind] = useState<ScoringKind>(initialKind);
  const kindControl = useRef<HTMLSelectElement>(null);
  const [length, setLength] = useState<9 | 18>(initialLength);
  const [period, setPeriod] = useState<ScoringPeriod>(initialPeriod);
  const dateWindow =
    period === "season"
      ? undefined
      : recentGolfDates(new Date(), timeZone, period);
  const history = useScoringHistory({
    uid,
    seasonId: visible ? seasonId : null,
    playerId,
    kind,
    length,
    dateWindow,
    practice: rounds,
    official,
    events,
  });
  if (!visible) return null;
  const filters = { seasonId, length, ...dateWindow };
  const metrics = golfMetrics(
    history.records,
    kind === "practice"
      ? { ...filters, kind }
      : {
          ...filters,
          kind,
          eligibleEventRoundIds: history.eligibleEventRoundIds,
        },
  );
  return (
    <section className="stats-workspace" aria-label="Round stats">
      <ScoringFilters
        kind={kind}
        kindControl={kindControl}
        setKind={setKind}
        length={length}
        setLength={setLength}
        periodFilter={{ value: period, onChange: setPeriod }}
      />
      {history.isPending && <p role="status">Loading round stats…</p>}
      {history.isError && (
        <p role="alert">
          Round stats couldn’t be loaded.{" "}
          <button className="text-link" onClick={history.refresh}>
            Try again
          </button>
        </p>
      )}
      {history.isReady && (
        <>
          {history.hasNextPage && (
            <p className="stats-partial-note entry-hint">
              Showing stats for the rounds loaded so far.
            </p>
          )}
          <ScoringNotes
            details={history.details}
            invalidCount={history.invalidCount}
            excludedDetail={metrics.excludedDetail}
          />
          {metrics.roundCount === 0 ? (
            <div className="stats-empty">
              <p role="status">No {length}-hole rounds in this view.</p>
              {kind !== "practice" && !history.hasNextPage && (
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => {
                    setKind("practice");
                    kindControl.current?.focus();
                  }}
                >
                  View practice stats{" "}
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              )}
            </div>
          ) : (
            <ScoringMeasures
              metrics={metrics}
              length={length}
              drills={
                onBrowseDrills
                  ? {
                      libraryPath: playerDrillLibraryPath,
                      onOpen: () => onBrowseDrills({ kind, length, period }),
                    }
                  : undefined
              }
            />
          )}
        </>
      )}
      {history.hasNextPage && (
        <div className="stats-load-more">
          <button
            className="button button-secondary"
            disabled={history.isFetchingNextPage}
            onClick={() => void history.fetchNextPage()}
          >
            {history.isFetchNextPageError
              ? "Retry loading earlier rounds"
              : "Load earlier rounds"}
          </button>
        </div>
      )}
    </section>
  );
}

export function ScoringFilters({
  kind,
  kindControl,
  setKind,
  length,
  setLength,
  periodFilter,
}: {
  kind: ScoringKind;
  kindControl?: Ref<HTMLSelectElement>;
  setKind: (kind: ScoringKind) => void;
  length: 9 | 18;
  setLength: (length: 9 | 18) => void;
  periodFilter: {
    value: ScoringPeriod;
    onChange: (value: ScoringPeriod) => void;
  };
}) {
  const sources = {
    practice: "Self-reported practice rounds",
    tournament: "Coach-confirmed tournament results",
    qualifier: "Coach-confirmed qualifier results",
  };
  return (
    <div className="scoring-filters">
      <div className="stats-toolbar stats-toolbar-period">
        <label className="scoring-kind">
          Round type
          <select
            ref={kindControl}
            value={kind}
            onChange={(change) => {
              const chosen = change.target.value;
              setKind(
                chosen === "practice" || chosen === "qualifier"
                  ? chosen
                  : "tournament",
              );
            }}
          >
            <option value="tournament">Tournament</option>
            <option value="qualifier">Qualifier</option>
            <option value="practice">Practice</option>
          </select>
        </label>
        <label className="scoring-kind">
          Period
          <select
            value={periodFilter.value}
            onChange={(change) => {
              const period = change.target.value;
              periodFilter.onChange(
                period === "30" ? 30 : period === "90" ? 90 : "season",
              );
            }}
          >
            <option value="season">Full season</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </select>
        </label>
        <LengthFilter length={length} setLength={setLength} />
        <p className="entry-hint scoring-source">{sources[kind]}</p>
      </div>
    </div>
  );
}

export function ScoringNotes({
  details,
  invalidCount,
  excludedDetail,
  includePending = true,
}: {
  details: ReturnType<typeof useScoringHistory>["details"];
  invalidCount: number;
  excludedDetail: ReturnType<typeof golfMetrics>["excludedDetail"];
  includePending?: boolean;
}) {
  const unavailable = invalidCount + details.unavailable;
  const notes = [
    includePending &&
      details.pending > 0 &&
      `${details.pending} ${details.pending === 1 ? "result awaiting" : "results awaiting"} coach confirmation`,
    details.nonCompleted > 0 &&
      `${details.nonCompleted} non-completed ${details.nonCompleted === 1 ? "result" : "results"} excluded`,
    details.cancelled > 0 &&
      `${details.cancelled} cancelled ${details.cancelled === 1 ? "round" : "rounds"} excluded`,
    unavailable > 0 &&
      `${unavailable} unreadable ${unavailable === 1 ? "round" : "rounds"} excluded`,
    excludedDetail.mismatch > 0 &&
      `${excludedDetail.mismatch} ${excludedDetail.mismatch === 1 ? "scorecard" : "scorecards"} with a different total excluded from game stats`,
    excludedDetail.invalid > 0 &&
      `${excludedDetail.invalid} unreadable ${excludedDetail.invalid === 1 ? "scorecard" : "scorecards"} excluded from game stats`,
  ].filter((note): note is string => typeof note === "string");
  if (!notes.length) return null;
  return (
    <ul
      className="scoring-notes entry-hint"
      aria-label="Rounds and scorecards excluded from stats"
    >
      {notes.map((note) => (
        <li key={note}>{note}</li>
      ))}
    </ul>
  );
}

export function LengthFilter({
  length,
  setLength,
}: {
  length: 9 | 18;
  setLength: (length: 9 | 18) => void;
}) {
  return (
    <div className="length-filter" role="group" aria-label="Round length">
      <button
        type="button"
        aria-pressed={length === 9}
        onClick={() => setLength(9)}
      >
        9 holes
      </button>
      <button
        type="button"
        aria-pressed={length === 18}
        onClick={() => setLength(18)}
      >
        18 holes
      </button>
    </div>
  );
}
import { ArrowRight } from "lucide-react";
