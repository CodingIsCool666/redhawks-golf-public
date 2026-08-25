import { useQuery } from "@tanstack/react-query";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type {
  OfficialRoundRepository,
  PracticeRepository,
} from "../../application/golf/repositories";
import { demoTeamId } from "../../application/identity/repository";
import type {
  IdentityRepository,
  SeasonEntry,
} from "../../application/identity/repository";
import { AssignedRounds } from "./AssignedRounds";
import { PracticeHistory } from "./PracticeHistory";
import { historySearch, readHistoryFilter } from "./RoundHistoryLink";

const types = {
  all: "All types",
  practice: "Practice",
  tournament: "Tournament",
  qualifier: "Qualifier",
};

export function PlayerRoundHistory({
  uid,
  active,
  identity,
  official,
  practice,
}: {
  uid: string;
  active: SeasonEntry;
  identity: Pick<IdentityRepository, "listSeasons">;
  official: OfficialRoundRepository;
  practice: PracticeRepository;
}) {
  const [params, setParams] = useSearchParams();
  const [expanded, setExpanded] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const filter = readHistoryFilter(params);
  const { kind } = filter;
  const archiveId = filter.season === active.id ? "" : filter.season;
  const needsCalendar = expanded || !!archiveId;
  const seasons = useQuery({
    queryKey: ["identity", demoTeamId, uid, "history-seasons", active.id],
    enabled: needsCalendar,
    queryFn: () => identity.listSeasons(),
  });
  const archives = (seasons.data ?? []).filter(
    (entry) => entry.season.status === "archived" && entry.id !== active.id,
  );
  // Only a season returned by the team calendar can scope a history query.
  const selected = archiveId
    ? archives.find((entry) => entry.id === archiveId)
    : active;
  const search = historySearch({ kind, season: archiveId });
  // A second select can change before React Router commits the first navigation.
  const pendingSearch = useRef(search);
  useLayoutEffect(() => {
    pendingSearch.current = search;
  }, [search]);
  const change = (key: "season" | "type", value: string) => {
    const next = new URLSearchParams(pendingSearch.current);
    next.set(key, value);
    pendingSearch.current = historySearch(readHistoryFilter(next));
    setParams(pendingSearch.current, { replace: true });
  };
  return (
    <>
      <div className="round-history-filters">
        <div className="round-history-heading">
          <button
            ref={toggle}
            type="button"
            className="round-history-toggle"
            aria-expanded={expanded}
            aria-controls="round-history-options"
            onClick={() => setExpanded(!expanded)}
          >
            <SlidersHorizontal size={17} aria-hidden="true" />
            {expanded ? (
              <strong>Filter rounds</strong>
            ) : (
              <span className="round-history-selection">
                <span className="sr-only">Filter rounds. </span>
                <strong>{types[kind]}</strong>
                <span>{selected?.season.name ?? "Earlier season"}</span>
              </span>
            )}
            <ChevronDown size={18} aria-hidden="true" />
          </button>
          {search && (expanded || !selected) && (
            <button
              className="text-link"
              type="button"
              onClick={() => {
                setExpanded(false);
                pendingSearch.current = "";
                setParams({}, { replace: true });
                toggle.current?.focus();
              }}
            >
              Reset filters
            </button>
          )}
        </div>
        <div id="round-history-options" hidden={!expanded}>
          <div className="round-history-options">
            <label className="scoring-kind">
              Season
              <select
                value={archiveId}
                onChange={(event) => change("season", event.target.value)}
              >
                <option value="">{active.season.name}</option>
                {!selected && (
                  <option disabled value={archiveId}>
                    Earlier season
                  </option>
                )}
                {archives.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.season.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="scoring-kind">
              Round type
              <select
                value={kind}
                onChange={(event) => change("type", event.target.value)}
              >
                {Object.entries(types).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        {needsCalendar && seasons.isPending && (
          <p className="entry-hint" role="status">
            {seasons.isPaused
              ? "Reconnect to check earlier seasons."
              : "Checking earlier seasons…"}
          </p>
        )}
        {needsCalendar && seasons.isError && (
          <p className="entry-hint" role="alert">
            Earlier seasons couldn’t be checked.{" "}
            <button
              className="text-link"
              onClick={() => void seasons.refetch()}
            >
              Try again
            </button>
          </p>
        )}
        {archiveId && selected && (
          <p className="entry-hint" role="status">
            Read-only season. New rounds go to {active.season.name}.
          </p>
        )}
        {!selected && seasons.isSuccess && (
          <p className="entry-hint" role="alert">
            That season is unavailable.
          </p>
        )}
      </div>
      {selected && kind !== "practice" && (
        <AssignedRounds
          uid={uid}
          seasonId={selected.id}
          official={official}
          kind={kind}
          search={search}
        />
      )}
      {selected && (kind === "all" || kind === "practice") && (
        <PracticeHistory
          uid={uid}
          seasonId={selected.id}
          rounds={practice}
          search={search}
        />
      )}
    </>
  );
}
