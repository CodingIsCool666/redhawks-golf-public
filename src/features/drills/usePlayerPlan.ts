import { useQueries } from "@tanstack/react-query";
import { useState } from "react";
import {
  planAssignments,
  playerPlanLine,
  practiceWeek,
  type PlayerPlanLine,
} from "../../domain/golf/practicePlan";
import { useTeamDate } from "../useTeamDate";
import {
  playerProgressQuery,
  type PlayerPracticeServices,
} from "./playerDrillWorkspace";
import { useAssignmentInbox } from "./useAssignmentInbox";

export function usePlayerPlan(
  services: Omit<PlayerPracticeServices, "library">,
  mode: "home" | "load",
) {
  const { uid, seasonId, season, timeZone, results } = services;
  const week = practiceWeek(useTeamDate(timeZone));
  const inbox = useAssignmentInbox(services, mode);
  const { active, feed } = inbox;
  const [limit, setLimit] = useState(mode === "home" ? 3 : 6);
  const plan = planAssignments(
    active.map((item) => item.assignment),
    week,
  );
  const visible = plan.slice(0, limit);
  // A version can have several deadlines. Reuse one private read for those
  // assignments, their personal bests, and the version's detail screen.
  const versions = [...new Set(visible.map((a) => a.versionId))];
  const progress = useQueries({
    queries: versions.map((versionId) => ({
      ...playerProgressQuery(results, uid, seasonId, versionId),
      staleTime: 120_000,
      retry: false,
    })),
  });
  const lines: PlayerPlanLine[] = [];
  let needsReview = false;
  for (const assignment of visible) {
    const read = progress[versions.indexOf(assignment.versionId)];
    // A removed session may still be in the invalidated cache until the
    // server confirms the updated history. Don't briefly award it again.
    if (!read?.isSuccess || read.isFetching || read.isPaused) continue;
    const { records, invalidCount, truncated } = read.data;
    const line =
      invalidCount || truncated
        ? null
        : playerPlanLine(assignment, records, uid, season.startsOn, week);
    if (line) lines.push(line);
    else needsReview = true;
  }
  const more = plan.length > limit;
  const pending =
    feed.isPending || progress.some((p) => p.isPending || p.isFetching);
  const paused = feed.isPaused || progress.some((p) => p.isPaused);
  const failed = progress.some((p) => p.isError);
  const ready =
    !paused &&
    !pending &&
    !failed &&
    !needsReview &&
    !more &&
    feed.isSuccess &&
    !inbox.invalid &&
    !feed.hasNextPage;
  const next =
    pending || paused || feed.isError
      ? undefined
      : lines.find((line) => !line.pastDue && !line.complete);
  return {
    ...inbox,
    week,
    plan,
    lines,
    ready,
    next,
    pending,
    paused,
    failed,
    needsReview,
    more,
    loadMore: () => setLimit(limit + 6),
    refreshing: feed.isFetching || progress.some((p) => p.isFetching),
    refresh: () => {
      void feed.refetch();
      for (const p of progress) void p.refetch();
    },
  };
}
export type PlayerPlan = ReturnType<typeof usePlayerPlan>;
