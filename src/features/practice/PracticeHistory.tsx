import { useInfiniteQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import type {
  PracticeCursor,
  PracticeRepository,
} from "../../application/golf/repositories";
import { RoundScore } from "./RoundScore";
import { GolfDate } from "./ScorecardSummary";
import { practiceRoundKey } from "./practiceQueryKeys";

export function usePracticeHistory(
  uid: string,
  seasonId: string | null,
  rounds: PracticeRepository,
  playerId: string | null = uid,
) {
  return useInfiniteQuery({
    queryKey: [...practiceRoundKey(uid), "history", seasonId, playerId],
    enabled: seasonId !== null,
    initialPageParam: null as PracticeCursor | null,
    queryFn: ({ pageParam }) => {
      if (seasonId === null) throw new Error("Choose a season.");
      return rounds.listPractice(seasonId, playerId, pageParam);
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function PracticeHistory({
  uid,
  seasonId,
  rounds,
  search,
}: {
  uid: string;
  seasonId: string;
  rounds: PracticeRepository;
  search: string;
}) {
  const history = usePracticeHistory(uid, seasonId, rounds);
  const played = history.data?.pages.flatMap((page) => page.records) ?? [];
  const malformed =
    history.data?.pages.reduce((count, page) => count + page.invalidCount, 0) ??
    0;
  return (
    <section className="practice-drafts" aria-labelledby="saved-rounds-title">
      <h2 id="saved-rounds-title">Saved rounds</h2>
      {history.isPending && (
        <p className="entry-hint" role="status">
          {history.fetchStatus === "paused"
            ? "Reconnect to view your saved rounds."
            : "Loading saved rounds…"}
        </p>
      )}
      {history.isError && (
        <p role="alert">
          Saved rounds couldn’t be loaded.{" "}
          <button className="text-link" onClick={() => void history.refetch()}>
            Try again
          </button>
        </p>
      )}
      {malformed > 0 && (
        <p className="entry-hint" role="alert">
          {malformed} {malformed === 1 ? "round needs" : "rounds need"} review
          before appearing here.
        </p>
      )}
      {history.isSuccess &&
        played.length === 0 &&
        malformed === 0 &&
        !history.hasNextPage && (
          <p className="entry-hint">No practice rounds saved this season.</p>
        )}
      {played.length > 0 && (
        <ul className="practice-list saved-round-list">
          {played.map((round) => (
            <li key={round.id}>
              <Link
                to={"/player/rounds/" + round.id + search}
                className="draft-row"
              >
                <div>
                  <strong>{round.courseSnapshot.courseName}</strong>
                  <span>
                    <GolfDate value={round.playedOn} /> ·{" "}
                    {round.courseSnapshot.length} holes
                  </span>
                </div>
                <RoundScore
                  gross={round.result.grossScore}
                  par={round.courseSnapshot.parTotal}
                />
                <ChevronRight
                  className="row-chevron"
                  size={18}
                  aria-hidden="true"
                />
              </Link>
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
          Load earlier rounds
        </button>
      )}
    </section>
  );
}
