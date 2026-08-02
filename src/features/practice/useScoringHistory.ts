import { useInfiniteQuery, useQueries } from "@tanstack/react-query";
import type {
  EventRepository,
  OfficialRoundRepository,
  PracticeCursor,
  PracticeRepository,
} from "../../application/golf/repositories";
import { officialScoringStatus } from "../../domain/golf/event";
import type { GolfEvent, GolfEventRound } from "../../domain/golf/event";
import type { ActiveRound, OfficialRound } from "../../domain/golf/round";
import type { recentGolfDates } from "../../domain/golf/values";
import { eventsKey } from "../events/eventQueryKeys";
import { usePracticeHistory } from "./PracticeHistory";
import { officialRoundKey } from "./practiceQueryKeys";

export type ScoringKind = ActiveRound["kind"];
export type PendingResultRound = {
  event: GolfEvent;
  round: GolfEventRound;
  count: number;
};

export function useScoringHistory({
  uid,
  seasonId,
  kind,
  length,
  dateWindow,
  reviewWindow,
  playerId,
  practice,
  official,
  events,
}: {
  uid: string;
  seasonId: string | null;
  kind: ScoringKind;
  length: 9 | 18;
  dateWindow?: ReturnType<typeof recentGolfDates>;
  reviewWindow?: { from: string; through: string };
  playerId: string | null;
  practice: PracticeRepository;
  official: OfficialRoundRepository;
  events: EventRepository;
}) {
  const practiceScores = usePracticeHistory(
    uid,
    kind === "practice" ? seasonId : null,
    practice,
    playerId,
  );
  const officialScores = useInfiniteQuery({
    queryKey: [...officialRoundKey(uid), "scoring", seasonId, kind, playerId],
    enabled: seasonId !== null && kind !== "practice",
    queryFn: ({ pageParam }) => {
      if (!seasonId || kind === "practice")
        throw new Error("Choose an official season view.");
      return official.listOfficialRounds(seasonId, kind, playerId, pageParam);
    },
    initialPageParam: null as PracticeCursor | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const officialSlots = (officialScores.data?.pages ?? [])
    .flatMap((page) => page.records)
    .filter(
      (slot) =>
        slot.courseSnapshot.length === length &&
        (!dateWindow ||
          (slot.playedOn >= dateWindow.from &&
            slot.playedOn <= dateWindow.through)),
    );
  const eventIds = [...new Set(officialSlots.map((slot) => slot.eventId))];
  const roundIds = [...new Set(officialSlots.map((slot) => slot.eventRoundId))];
  const parents = useQueries({
    queries: eventIds.map((id) => ({
      queryKey: [...eventsKey(uid), "detail", id],
      queryFn: () => events.getEvent(id),
      refetchOnMount: "always" as const,
    })),
  });
  const rounds = useQueries({
    queries: roundIds.map((id) => ({
      queryKey: [...eventsKey(uid), "setup", id],
      queryFn: () => events.getRound(id),
      refetchOnMount: "always" as const,
    })),
  });
  const parentById = new Map(
    eventIds.map((id, index) => [
      id,
      parents[index]?.isSuccess ? parents[index]?.data : null,
    ]),
  );
  const roundById = new Map(
    roundIds.map((id, index) => [
      id,
      rounds[index]?.isSuccess ? rounds[index]?.data : null,
    ]),
  );
  const linksPending = [...parents, ...rounds].some(
    (record) => record.isPending,
  );
  const details = { pending: 0, nonCompleted: 0, cancelled: 0, unavailable: 0 };
  const eligibleEventRoundIds = new Set<string>();
  const completed: OfficialRound[] = [];
  const pendingRounds = new Map<string, PendingResultRound>();
  for (const slot of officialSlots) {
    const event = parentById.get(slot.eventId);
    const round = roundById.get(slot.eventRoundId);
    const status = officialScoringStatus(slot, event, round);
    if (status === "completed") {
      completed.push(slot);
      eligibleEventRoundIds.add(slot.eventRoundId);
      continue;
    }
    details[status] += 1;
    if (
      reviewWindow &&
      status === "pending" &&
      slot.resultRevision === 0 &&
      event?.status === "open" &&
      round?.status === "open" &&
      slot.playedOn === round.playedOn &&
      slot.playedOn >= reviewWindow.from &&
      slot.playedOn <= reviewWindow.through
    ) {
      const pending = pendingRounds.get(round.id);
      if (pending) pending.count += 1;
      else pendingRounds.set(round.id, { event, round, count: 1 });
    }
  }
  const current = kind === "practice" ? practiceScores : officialScores;
  const records =
    kind === "practice"
      ? (practiceScores.data?.pages.flatMap((page) => page.records) ?? [])
      : completed;
  return {
    records,
    details,
    pendingRounds: [...pendingRounds.values()],
    eligibleEventRoundIds,
    invalidCount:
      current.data?.pages.reduce((sum, page) => sum + page.invalidCount, 0) ??
      0,
    isPending: current.isPending || linksPending,
    isFetching:
      current.isFetching ||
      [...parents, ...rounds].some((record) => record.isFetching),
    isReady:
      Boolean(current.data) &&
      !linksPending &&
      (!current.isError || current.isFetchNextPageError),
    isError: current.isError && !current.isFetchNextPageError,
    isFetchNextPageError: current.isFetchNextPageError,
    hasNextPage: current.hasNextPage,
    isFetchingNextPage: current.isFetchingNextPage,
    fetchNextPage: current.fetchNextPage,
    refresh: () => {
      void current.refetch();
      for (const record of [...parents, ...rounds]) void record.refetch();
    },
  };
}
