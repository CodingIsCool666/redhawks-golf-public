import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  RefreshCw,
} from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type {
  EventRepository,
  OfficialRoundRepository,
  PracticeRepository,
} from "../../application/golf/repositories";
import { demoTeamId } from "../../application/identity/repository";
import type { IdentityRepository } from "../../application/identity/repository";
import { equalPlayerMean, golfMetrics } from "../../domain/golf/metrics";
import type { ActiveRound } from "../../domain/golf/round";
import { recentGolfDates } from "../../domain/golf/values";
import { ScoringFilters, ScoringNotes, RoundStats } from "./RoundStats";
import type { ScoringPeriod } from "./RoundStats";
import { formatMetric, shortGameLabels } from "./measureDisplay";
import { useScoringHistory } from "./useScoringHistory";
import type { ScoringKind } from "./useScoringHistory";
import { GolfDate } from "./ScorecardSummary";
import "./practice.css";

const comparisons = {
  scoringAverage: {
    label: "Scoring average",
    column: "Avg.",
    sample: "Best",
    ascending: true,
  },
  fir: {
    label: "Fairways hit",
    column: "FIR",
    sample: "Hits / known",
    ascending: false,
  },
  gir: {
    label: "Greens in regulation",
    column: "GIR",
    sample: "Hits / known",
    ascending: false,
  },
  upAndDown: {
    label: shortGameLabels.upAndDown,
    column: "Up-and-down",
    sample: "Made / chances",
    ascending: false,
  },
  proximity100: {
    label: shortGameLabels.proximity100,
    column: "Proximity",
    sample: "Recorded shots",
    ascending: true,
  },
  threeOrBetter160: {
    label: shortGameLabels.threeOrBetter160,
    column: "3 or better",
    sample: "Made / chances",
    ascending: false,
  },
} as const;
type Comparison = keyof typeof comparisons;

function comparisonMetric(
  metrics: ReturnType<typeof golfMetrics>,
  comparison: Comparison,
) {
  return comparison === "scoringAverage" ||
    comparison === "fir" ||
    comparison === "gir"
    ? metrics[comparison]
    : metrics.shortGame[comparison];
}

function compareValues(a: number | null, b: number | null, ascending: boolean) {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return ascending ? a - b : b - a;
}

export function CoachPerformance({
  uid,
  identity,
  rounds,
  official,
  events,
}: {
  uid: string;
  identity: IdentityRepository;
  rounds: PracticeRepository;
  official: OfficialRoundRepository;
  events: EventRepository;
}) {
  const [kind, setKind] = useState<ScoringKind>("tournament");
  const [length, setLength] = useState<9 | 18>(18);
  const [period, setPeriod] = useState<ScoringPeriod>("season");
  const [comparison, setComparison] = useState<Comparison>("scoringAverage");
  const [ascending, setAscending] = useState(true);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const returnFocus = useRef<string | null>(null);
  const focusProfile = useCallback((heading: HTMLHeadingElement | null) => {
    heading?.focus();
  }, []);
  const scope = ["identity", demoTeamId, uid];
  const access = useQuery({
    queryKey: [...scope, "team"],
    queryFn: () => identity.getTeamContext(),
  });
  const roster = useInfiniteQuery({
    queryKey: [...scope, "roster"],
    queryFn: ({ pageParam }) => identity.listRoster(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const seasonId = access.data?.team.activeSeasonId ?? null;
  const timeZone = access.data?.team.timezone;
  const dateWindow =
    period === "season" || !timeZone
      ? undefined
      : recentGolfDates(new Date(), timeZone, period);
  const scores = useScoringHistory({
    uid,
    seasonId,
    kind,
    length,
    dateWindow,
    playerId: null,
    practice: rounds,
    official,
    events,
  });
  const players =
    roster.data?.pages
      .flatMap((page) => page.entries)
      .filter((player) => player.active) ?? [];
  const focused = players.find((player) => player.uid === focusedId);
  const filters = { seasonId: seasonId ?? "", length, ...dateWindow };
  const selection =
    kind === "practice"
      ? { ...filters, kind }
      : {
          ...filters,
          kind,
          eligibleEventRoundIds: scores.eligibleEventRoundIds,
        };
  const byPlayer = new Map<string, ActiveRound[]>();
  for (const round of scores.records) {
    const existing = byPlayer.get(round.playerId);
    if (existing) existing.push(round);
    else byPlayer.set(round.playerId, [round]);
  }
  const rows = players
    .map((player) => {
      const played = byPlayer.get(player.uid) ?? [];
      const metrics = golfMetrics(played, selection);
      const newest = metrics.trend.at(-1);
      return { player, metrics, newest };
    })
    .sort(
      (a, b) =>
        compareValues(
          comparisonMetric(a.metrics, comparison).value,
          comparisonMetric(b.metrics, comparison).value,
          ascending,
        ) ||
        a.player.displayName.localeCompare(b.player.displayName, "en-US") ||
        a.player.uid.localeCompare(b.player.uid, "en-US"),
    );
  const rosterReady =
    roster.isSuccess || (roster.isFetchNextPageError && Boolean(roster.data));
  const compareScore = comparison === "scoringAverage";
  const { label: compareLabel, column, sample } = comparisons[comparison];
  const SortDirection = ascending ? ArrowUp : ArrowDown;

  function refresh() {
    void access.refetch();
    void roster.refetch();
    if (seasonId) scores.refresh();
  }

  if (focused && seasonId && timeZone)
    return (
      <>
        <button
          type="button"
          className="entry-back"
          onClick={() => {
            returnFocus.current = focused.uid;
            setFocusedId(null);
          }}
        >
          <ArrowLeft size={17} aria-hidden="true" /> All players
        </button>
        <header className="practice-heading">
          <h1 tabIndex={-1} ref={focusProfile}>
            {focused.displayName}
          </h1>
        </header>
        <RoundStats
          uid={uid}
          seasonId={seasonId}
          timeZone={timeZone}
          playerId={focused.uid}
          rounds={rounds}
          official={official}
          events={events}
          initialKind={kind}
          initialLength={length}
          initialPeriod={period}
        />
      </>
    );

  return (
    <>
      <header className="practice-heading coach-performance-heading">
        <div>
          {access.data?.season && (
            <p className="practice-overline">{access.data.season.name}</p>
          )}
          <h1>Player performance</h1>
        </div>
        <button
          type="button"
          className="button button-secondary coach-performance-refresh"
          aria-label="Refresh performance"
          onClick={refresh}
          disabled={access.isFetching || roster.isFetching || scores.isFetching}
        >
          <RefreshCw size={16} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </header>
      <ScoringFilters
        kind={kind}
        setKind={setKind}
        length={length}
        setLength={setLength}
        periodFilter={{ value: period, onChange: setPeriod }}
      />
      {(access.isPending ||
        roster.isPending ||
        (seasonId && scores.isPending)) && (
        <p role="status">Loading player performance…</p>
      )}
      {(access.isError ||
        (roster.isError && !roster.isFetchNextPageError) ||
        scores.isError) && (
        <p role="alert">
          Performance couldn’t be loaded.{" "}
          <button className="text-link" onClick={refresh}>
            Try again
          </button>
        </p>
      )}
      {access.isSuccess && !seasonId && (
        <p className="practice-empty">There’s no active season.</p>
      )}
      {(scores.hasNextPage || roster.hasNextPage) && (
        <p className="stats-partial-note entry-hint">
          Showing the players and rounds loaded so far.
        </p>
      )}
      {scores.isReady && (
        <ScoringNotes
          details={scores.details}
          invalidCount={scores.invalidCount}
          excludedDetail={golfMetrics(scores.records, selection).excludedDetail}
        />
      )}
      {scores.isReady &&
        rosterReady &&
        (rows.length > 0 ? (
          <>
            <TeamAverages players={rows.map((row) => row.metrics)} />
            <section aria-labelledby="player-comparison-title">
              <div className="coach-comparison-heading">
                <div>
                  <h2 id="player-comparison-title">Player comparison</h2>
                  {!compareScore && (
                    <p className="entry-hint">
                      {comparison === "fir" || comparison === "gir"
                        ? "Hits and opportunities come from player scorecards."
                        : "The table uses recorded shots and chances from player scorecards."}
                    </p>
                  )}
                </div>
                <label className="scoring-kind">
                  Compare by
                  <select
                    value={comparison}
                    onChange={(change) => {
                      const next = (
                        Object.keys(comparisons) as Comparison[]
                      ).find((key) => key === change.target.value);
                      if (next) {
                        setComparison(next);
                        setAscending(comparisons[next].ascending);
                      }
                    }}
                  >
                    {Object.entries(comparisons).map(([key, choice]) => (
                      <option key={key} value={key}>
                        {choice.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div
                className="coach-practice-table"
                role="region"
                aria-label="Player comparison table"
                tabIndex={0}
              >
                <table>
                  <caption className="sr-only">
                    Performance for {length}-hole {kind} rounds
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Player</th>
                      <th
                        scope="col"
                        aria-sort={ascending ? "ascending" : "descending"}
                      >
                        <button
                          type="button"
                          className="coach-sort-button"
                          onClick={() => setAscending((previous) => !previous)}
                          aria-label={
                            `Sort by ${compareLabel.toLowerCase()}, ` +
                            (ascending ? "high to low" : "low to high")
                          }
                        >
                          {column}
                          <SortDirection size={15} aria-hidden="true" />
                        </button>
                      </th>
                      <th scope="col">{sample}</th>
                      <th scope="col">Rounds</th>
                      <th scope="col" className="coach-last-round">
                        Last played
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ player, metrics, newest }) => {
                      const metric = comparisonMetric(metrics, comparison);
                      return (
                        <tr key={player.uid}>
                          <th scope="row">
                            <button
                              type="button"
                              className="text-link"
                              ref={(button) => {
                                if (
                                  button &&
                                  returnFocus.current === player.uid
                                ) {
                                  returnFocus.current = null;
                                  button.focus();
                                }
                              }}
                              onClick={() => setFocusedId(player.uid)}
                            >
                              {player.displayName}
                            </button>
                          </th>
                          <td>{formatMetric(metric)}</td>
                          <td>
                            {compareScore
                              ? (metrics.bestRounds[0]?.gross ?? "—")
                              : metric.value === null
                                ? "—"
                                : metric.unit === "feet"
                                  ? metric.coverageCount
                                  : `${metric.numerator} / ${metric.denominator}`}
                          </td>
                          <td>{metrics.roundCount}</td>
                          <td className="coach-last-round">
                            {newest ? <GolfDate value={newest.date} /> : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        ) : (
          <p className="practice-empty">Approved players will appear here.</p>
        ))}
      <div className="coach-page-actions">
        {roster.hasNextPage && (
          <button
            type="button"
            className="button button-secondary"
            disabled={roster.isFetchingNextPage}
            onClick={() => void roster.fetchNextPage()}
          >
            {roster.isFetchNextPageError
              ? "Retry loading players"
              : "Load more players"}
          </button>
        )}
        {scores.hasNextPage && (
          <button
            type="button"
            className="button button-secondary"
            disabled={scores.isFetchingNextPage}
            onClick={() => void scores.fetchNextPage()}
          >
            {scores.isFetchNextPageError
              ? "Retry loading earlier rounds"
              : "Load earlier rounds"}
          </button>
        )}
      </div>
    </>
  );
}

function TeamAverages({
  players,
}: {
  players: ReturnType<typeof golfMetrics>[];
}) {
  const keys = ["scoringAverage", "fir", "gir"] as const;
  return (
    <section
      className="coach-team-averages"
      aria-labelledby="team-averages-title"
    >
      <div className="coach-team-title">
        <h2 id="team-averages-title">Team averages</h2>
        <Link className="text-link ranking-open" to="/coach/rankings">
          Ranking preview <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
      <p className="entry-hint">Each player with data counts equally.</p>
      <dl className="stats-ledger">
        {keys.map((key) => {
          const metric = equalPlayerMean(
            players.map((player) => player[key].value),
            key === "scoringAverage" ? "strokes" : "percent",
          );
          return (
            <div key={key}>
              <dt>{comparisons[key].label}</dt>
              <dd>
                <span>{formatMetric(metric)}</span>
                <span className="stats-ledger-detail">
                  {metric.coverageCount} of {players.length}{" "}
                  {players.length === 1 ? "player" : "players"}
                </span>
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
