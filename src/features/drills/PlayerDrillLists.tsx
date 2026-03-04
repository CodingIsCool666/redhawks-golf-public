import { useInfiniteQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import type { DrillCursor } from "../../application/golf/drills";
import type { DrillResultCursor } from "../../application/golf/drillResults";
import type { DrillResult } from "../../domain/golf/drillResult";
import type {
  AssignmentMember,
  DrillAssignment,
} from "../../domain/golf/drillAssignment";
import { GolfDate } from "../practice/ScorecardSummary";
import {
  assignmentDate,
  assignmentStatusLabels,
} from "./assignmentPresentation";
import { drillCategoryLabels } from "./drillPresentation";
import {
  practiceQueryScope,
  type PlayerPracticeServices,
} from "./playerDrillWorkspace";
import {
  playerAssignmentPath,
  playerDrillLibraryPath,
  playerDrillPath,
  playerSessionPath,
} from "./playerDrillPaths";

function ListFeedback({
  query,
  name,
  invalid,
}: {
  query: {
    isPending: boolean;
    isError: boolean;
    hasNextPage: boolean;
    isFetchingNextPage: boolean;
    refetch: () => Promise<unknown>;
    fetchNextPage: () => Promise<unknown>;
  };
  name: string;
  invalid: boolean;
}) {
  return (
    <>
      {query.isPending && <p role="status">Loading {name}…</p>}
      {query.isError && (
        <div className="drill-query-note">
          <p role="alert">Your {name} couldn’t be loaded.</p>
          <button className="text-link" onClick={() => void query.refetch()}>
            Try again
          </button>
        </div>
      )}
      {invalid && (
        <div className="player-practice-notice">
          <p role="alert">Some {name} couldn’t be opened.</p>
          <button className="text-link" onClick={() => void query.refetch()}>
            Reload {name}
          </button>
        </div>
      )}
      {query.hasNextPage && (
        <button
          className="text-link"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          Load more {name}
        </button>
      )}
    </>
  );
}

export function PlayerAssignmentInbox({
  uid,
  seasonId,
  assignments,
}: PlayerPracticeServices) {
  const feed = useInfiniteQuery({
    queryKey: [...practiceQueryScope(uid, seasonId), "assignments"],
    queryFn: async ({ pageParam }) => {
      const links = await assignments.listPlayerLinks(uid, seasonId, pageParam);
      const records: { link: AssignmentMember; assignment: DrillAssignment }[] =
        [];
      let invalidCount = links.invalidCount;
      for (let index = 0; index < links.records.length; index += 5) {
        const batch = links.records.slice(index, index + 5);
        const saved = await Promise.allSettled(
          batch.map((link) => assignments.getAssignment(link.assignmentId)),
        );
        batch.forEach((link, item) => {
          const result = saved[item];
          const assignment =
            result?.status === "fulfilled" ? result.value : null;
          if (
            !assignment ||
            assignment.versionId !== link.versionId ||
            assignment.releaseNumber !== link.releaseNumber ||
            assignment.seasonId !== seasonId
          )
            invalidCount += 1;
          else records.push({ assignment, link });
        });
      }
      return { ...links, records, invalidCount };
    },
    initialPageParam: null as number | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchOnMount: "always",
  });
  const rows = feed.data?.pages.flatMap((page) => page.records) ?? [];
  const invalid =
    feed.data?.pages.some((page) => page.invalidCount > 0) ?? false;
  return (
    <section aria-label="My assignments">
      {feed.isSuccess && !rows.length && !invalid && (
        <div className="player-practice-empty">
          <h2>No assignments this season</h2>
          <Link className="button button-secondary" to={playerDrillLibraryPath}>
            Browse drills
          </Link>
        </div>
      )}
      {rows.length > 0 && (
        <ul className="player-practice-list">
          {rows.map(({ assignment, link }) => {
            const status =
              link.status === "cancelled" ? "cancelled" : assignment.status;
            return (
              <li key={assignment.id}>
                <Link to={playerAssignmentPath(assignment.id)}>
                  <span>
                    <strong>{assignment.title}</strong>
                    <small>
                      {assignment.requiredSessions}{" "}
                      {assignment.requiredSessions === 1
                        ? "session"
                        : "sessions"}
                      {assignment.dueOn && (
                        <>
                          {" "}
                          · Due{" "}
                          <time dateTime={assignment.dueOn}>
                            {assignmentDate(assignment.dueOn)}
                          </time>
                        </>
                      )}
                    </small>
                  </span>
                  <span className="assignment-status" data-status={status}>
                    {assignmentStatusLabels[status]}
                  </span>
                  <ChevronRight size={17} aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <ListFeedback query={feed} name="assignments" invalid={invalid} />
    </section>
  );
}

export function PlayerDrillDirectory({
  uid,
  seasonId,
  library,
}: PlayerPracticeServices) {
  const feed = useInfiniteQuery({
    queryKey: [...practiceQueryScope(uid, seasonId), "library"],
    queryFn: ({ pageParam }) => library.listDrills("active", pageParam),
    initialPageParam: null as DrillCursor<string> | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchOnMount: "always",
  });
  const rows = feed.data?.pages.flatMap((page) => page.records) ?? [];
  const invalid =
    feed.data?.pages.some((page) => page.invalidCount > 0) ?? false;
  return (
    <section aria-label="Drill library">
      {feed.isSuccess && !rows.length && !invalid && (
        <p className="player-practice-empty">No drills are available.</p>
      )}
      {rows.length > 0 && (
        <ul className="player-practice-list">
          {rows.map((drill) => (
            <li key={drill.id}>
              <Link to={playerDrillPath(drill.id)}>
                <span>
                  <strong>{drill.title}</strong>
                  <small>{drillCategoryLabels[drill.category]}</small>
                </span>
                <ChevronRight size={17} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <ListFeedback query={feed} name="drills" invalid={invalid} />
    </section>
  );
}

export function sessionScore(result: DrillResult) {
  return result.measurementType === "successCount"
    ? `${result.successes} of ${result.attempts}`
    : `${result.strokes} ${result.strokes === 1 ? "stroke" : "strokes"}`;
}

export function PlayerDrillSessions({
  uid,
  seasonId,
  results,
}: PlayerPracticeServices) {
  const feed = useInfiniteQuery({
    queryKey: [...practiceQueryScope(uid, seasonId), "sessions"],
    queryFn: ({ pageParam }) =>
      results.listPlayerResults(uid, seasonId, pageParam),
    initialPageParam: null as DrillResultCursor | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchOnMount: "always",
  });
  const rows = feed.data?.pages.flatMap((page) => page.records) ?? [];
  const invalid =
    feed.data?.pages.some((page) => page.invalidCount > 0) ?? false;
  return (
    <section aria-label="My sessions">
      {feed.isSuccess && !rows.length && !invalid && (
        <p className="player-practice-empty">
          No drill sessions saved this season.
        </p>
      )}
      {rows.length > 0 && (
        <ul className="player-practice-list">
          {rows.map((result) => (
            <li key={result.id}>
              <Link to={playerSessionPath(result.id)}>
                <span>
                  <strong>{result.drillTitle}</strong>
                  <small>
                    <GolfDate value={result.performedOn} />
                  </small>
                </span>
                <span className="player-practice-row-score">
                  {sessionScore(result)}
                </span>
                <ChevronRight size={17} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <ListFeedback query={feed} name="sessions" invalid={invalid} />
    </section>
  );
}
