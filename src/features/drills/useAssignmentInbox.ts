import { useInfiniteQuery } from "@tanstack/react-query";
import type {
  AssignmentMember,
  DrillAssignment,
} from "../../domain/golf/drillAssignment";
import {
  practiceQueryScope,
  readReleasedAssignment,
  type PlayerPracticeServices,
} from "./playerDrillWorkspace";

export function useAssignmentInbox(
  {
    uid,
    seasonId,
    assignments,
  }: Pick<PlayerPracticeServices, "uid" | "seasonId" | "assignments">,
  mode: "load" | "cached" | "home",
) {
  const feed = useInfiniteQuery({
    enabled: mode !== "cached",
    queryKey: [...practiceQueryScope(uid, seasonId), "assignments"],
    queryFn: async ({ pageParam }) => {
      const links = await assignments.listPlayerLinks(uid, seasonId, pageParam);
      const records: { link: AssignmentMember; assignment: DrillAssignment }[] =
        [];
      let invalidCount = links.invalidCount;
      for (let index = 0; index < links.records.length; index += 5) {
        const batch = links.records.slice(index, index + 5);
        const saved = await Promise.allSettled(
          batch.map((link) =>
            readReleasedAssignment(assignments, link, seasonId),
          ),
        );
        batch.forEach((link, item) => {
          const result = saved[item];
          const assignment =
            result?.status === "fulfilled" ? result.value : null;
          if (
            !assignment ||
            link.playerId !== uid ||
            link.seasonId !== seasonId ||
            link.assignmentId !== assignment.id
          )
            invalidCount += 1;
          else records.push({ assignment, link });
        });
      }
      return { ...links, records, invalidCount };
    },
    initialPageParam: null as number | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    staleTime: mode === "home" ? 120_000 : 0,
    refetchOnMount: mode === "home" ? true : "always",
  });
  const rows = (feed.data?.pages.flatMap((page) => page.records) ?? []).map(
    ({ assignment, link }) => ({
      assignment,
      status:
        link.status === "cancelled"
          ? ("cancelled" as const)
          : assignment.status,
    }),
  );
  const active = rows.filter(({ status }) => status === "active");
  const past = rows.filter(({ status }) => status !== "active");
  const invalid =
    feed.data?.pages.some((page) => page.invalidCount > 0) ?? false;
  return { feed, active, past, invalid };
}
