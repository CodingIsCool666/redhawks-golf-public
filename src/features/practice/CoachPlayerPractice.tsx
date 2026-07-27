import { useInfiniteQuery } from "@tanstack/react-query";
import type {
  DrillResultCursor,
  DrillResults,
} from "../../application/golf/drillResults";
import { demoTeamId } from "../../application/identity/repository";
import { sessionScore } from "../drills/drillPresentation";
import { GolfDate } from "./ScorecardSummary";

export function CoachPlayerPractice({
  uid,
  playerId,
  seasonId,
  results,
}: {
  uid: string;
  playerId: string;
  seasonId: string;
  results: DrillResults;
}) {
  const history = useInfiniteQuery({
    queryKey: ["coach-practice-history", demoTeamId, uid, playerId, seasonId],
    queryFn: ({ pageParam }) =>
      results.listPlayerResults(playerId, seasonId, pageParam),
    initialPageParam: null as DrillResultCursor | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchOnMount: "always",
  });
  const rows = history.data?.pages.flatMap((page) => page.records) ?? [];
  const invalid = history.data?.pages.some((page) => page.invalidCount > 0);
  const empty =
    history.isSuccess && !history.hasNextPage && !invalid && !rows.length;

  return (
    <section
      className="coach-session-history"
      aria-labelledby="coach-session-title"
    >
      <h2 id="coach-session-title">Practice history</h2>
      {history.isPending && (
        <p role="status">
          {history.fetchStatus === "paused"
            ? "Reconnect to load practice history."
            : "Loading practice history…"}
        </p>
      )}
      {history.isError && !history.isFetchNextPageError && (
        <div className="drill-query-note">
          <p role="alert">Practice history couldn’t be loaded.</p>
          <button className="text-link" onClick={() => void history.refetch()}>
            Try again
          </button>
        </div>
      )}
      {invalid && (
        <p className="entry-hint" role="alert">
          Some session records need review.
        </p>
      )}
      {empty && (
        <p className="practice-empty">No sessions saved this season.</p>
      )}
      {rows.length > 0 && (
        <ul className="coach-session-list" aria-label="Drill sessions">
          {rows.map((result) => (
            <li key={result.id}>
              <div>
                <strong>{result.drillTitle}</strong>
                <p>
                  <GolfDate value={result.performedOn} /> ·{" "}
                  {result.assignmentId ? "Assigned" : "Voluntary"}
                </p>
              </div>
              <span className="coach-session-score">
                {sessionScore(result)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {history.hasNextPage && (
        <button
          className="button button-secondary"
          disabled={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
        >
          {history.isFetchingNextPage
            ? "Loading earlier sessions…"
            : history.isFetchNextPageError
              ? "Retry loading earlier sessions"
              : "Load earlier sessions"}
        </button>
      )}
    </section>
  );
}
