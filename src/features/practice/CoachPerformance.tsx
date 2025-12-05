import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import type { PracticeRepository } from "../../application/golf/repositories";
import { demoTeamId } from "../../application/identity/repository";
import type { IdentityRepository } from "../../application/identity/repository";
import { golfMetrics } from "../../domain/golf/metrics";
import type { PracticeRound } from "../../domain/golf/round";
import { usePracticeHistory } from "./PracticeHistory";
import { LengthFilter, PracticeStats, formatMetric } from "./PracticeStats";
import { GolfDate } from "./ScorecardSummary";
import "./practice.css";

export function CoachPerformance({
  uid,
  identity,
  rounds,
}: {
  uid: string;
  identity: IdentityRepository;
  rounds: PracticeRepository;
}) {
  const [length, setLength] = useState<9 | 18>(18);
  const [focusedId, setFocusedId] = useState<string | null>(null);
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
  const scores = usePracticeHistory(uid, seasonId, rounds, null);
  const players =
    roster.data?.pages
      .flatMap((page) => page.entries)
      .filter((player) => player.active) ?? [];
  const focused = players.find((player) => player.uid === focusedId);
  const records = scores.data?.pages.flatMap((page) => page.records) ?? [];
  const invalid =
    scores.data?.pages.reduce((count, page) => count + page.invalidCount, 0) ??
    0;
  const byPlayer = new Map<string, PracticeRound[]>();
  for (const round of records) {
    const existing = byPlayer.get(round.playerId);
    if (existing) existing.push(round);
    else byPlayer.set(round.playerId, [round]);
  }
  const rows = players
    .map((player) => {
      const played = byPlayer.get(player.uid) ?? [];
      const metrics = golfMetrics(played, {
        seasonId: seasonId ?? "",
        length,
        kind: "practice",
      });
      const newest = played.find(
        (round) => round.courseSnapshot.length === length,
      );
      return { player, metrics, newest };
    })
    .sort(
      (a, b) =>
        (a.metrics.scoringAverage.value ?? Infinity) -
          (b.metrics.scoringAverage.value ?? Infinity) ||
        a.player.displayName.localeCompare(b.player.displayName, "en-US"),
    );

  function refresh() {
    void access.refetch();
    void roster.refetch();
    if (seasonId) void scores.refetch();
  }

  if (focused && seasonId)
    return (
      <>
        <button
          type="button"
          className="entry-back"
          onClick={() => setFocusedId(null)}
        >
          <ArrowLeft size={17} aria-hidden="true" /> All players
        </button>
        <header className="practice-heading">
          <h1>{focused.displayName}</h1>
        </header>
        <PracticeStats
          uid={uid}
          seasonId={seasonId}
          playerId={focused.uid}
          rounds={rounds}
          initialLength={length}
        />
      </>
    );

  return (
    <>
      <header className="practice-heading">
        <div>
          {access.data?.season && (
            <p className="practice-overline">{access.data.season.name}</p>
          )}
          <h1>Player performance</h1>
        </div>
        <button
          type="button"
          className="button button-secondary"
          onClick={refresh}
          disabled={access.isFetching || roster.isFetching || scores.isFetching}
        >
          Refresh
        </button>
      </header>
      <div className="stats-toolbar">
        <p>Self-reported practice rounds</p>
        <LengthFilter length={length} setLength={setLength} />
      </div>
      {(access.isPending ||
        roster.isPending ||
        (seasonId && scores.isPending)) && (
        <p role="status">Loading player performance…</p>
      )}
      {(access.isError || roster.isError || scores.isError) && (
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
      {scores.isSuccess && invalid > 0 && (
        <p className="entry-hint" role="alert">
          {invalid} {invalid === 1 ? "round needs" : "rounds need"} review and
          was excluded.
        </p>
      )}
      {scores.isSuccess &&
        roster.isSuccess &&
        (rows.length > 0 ? (
          <div className="coach-practice-table">
            <table>
              <caption className="sr-only">
                Practice performance for {length}-hole rounds
              </caption>
              <thead>
                <tr>
                  <th scope="col">Player</th>
                  <th scope="col">Avg.</th>
                  <th scope="col">Best</th>
                  <th scope="col">Rounds</th>
                  <th scope="col" className="coach-last-round">
                    Last played
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ player, metrics, newest }) => (
                  <tr key={player.uid}>
                    <th scope="row">
                      <button
                        type="button"
                        className="text-link"
                        onClick={() => setFocusedId(player.uid)}
                      >
                        {player.displayName}
                      </button>
                    </th>
                    <td>{formatMetric(metrics.scoringAverage)}</td>
                    <td>{metrics.bestRounds[0]?.gross ?? "—"}</td>
                    <td>{metrics.roundCount}</td>
                    <td className="coach-last-round">
                      {newest ? <GolfDate value={newest.playedOn} /> : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="practice-empty">Approved players will appear here.</p>
        ))}
      {(scores.hasNextPage || roster.hasNextPage) && (
        <p className="entry-hint">
          Showing the players and rounds loaded so far.
        </p>
      )}
      <div className="coach-page-actions">
        {roster.hasNextPage && (
          <button
            type="button"
            className="button button-secondary"
            disabled={roster.isFetchingNextPage}
            onClick={() => void roster.fetchNextPage()}
          >
            Load more players
          </button>
        )}
        {scores.hasNextPage && (
          <button
            type="button"
            className="button button-secondary"
            disabled={scores.isFetchingNextPage}
            onClick={() => void scores.fetchNextPage()}
          >
            Load earlier rounds
          </button>
        )}
      </div>
    </>
  );
}
