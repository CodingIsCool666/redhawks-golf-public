import { useInfiniteQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  CircleDot,
  Crosshair,
  Flag,
  Map,
  Target,
} from "lucide-react";
import { Link } from "react-router-dom";
import type { DrillCursor } from "../../application/golf/drills";
import type { DrillResultCursor } from "../../application/golf/drillResults";
import { drillCategorySchema } from "../../domain/golf/drill";
import type {
  AssignmentMember,
  DrillAssignment,
} from "../../domain/golf/drillAssignment";
import { GolfDate } from "../practice/ScorecardSummary";
import {
  assignmentDate,
  assignmentStatusLabels,
  formatDrillTarget,
} from "./assignmentPresentation";
import { drillCategoryLabels, sessionScore } from "./drillPresentation";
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

const skillIcons = {
  putting: CircleDot,
  shortGame: Flag,
  approach: Crosshair,
  driving: ArrowUpRight,
  courseManagement: Map,
  other: Target,
};

function ListFeedback({
  query,
  name,
  invalid,
}: {
  query: {
    isPending: boolean;
    isError: boolean;
    fetchStatus: "fetching" | "paused" | "idle";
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
      {query.isPending && (
        <p className="player-practice-feedback" role="status">
          {query.fetchStatus === "paused"
            ? `Reconnect to load ${name}.`
            : `Loading ${name}…`}
        </p>
      )}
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
          className="button button-secondary"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {query.isFetchingNextPage ? `Loading ${name}…` : `Load more ${name}`}
        </button>
      )}
    </>
  );
}

function ActiveAssignment({ assignment }: { assignment: DrillAssignment }) {
  const Icon = skillIcons[assignment.protocol.category];
  const hasTarget =
    assignment.targetStrokes !== null || assignment.targetSuccesses !== null;
  return (
    <Link
      className="practice-assignment-card"
      to={playerAssignmentPath(assignment.id)}
    >
      <div className="practice-assignment-card-title">
        <span className="practice-skill-icon">
          <Icon size={21} aria-hidden="true" />
        </span>
        <h3>{assignment.title}</h3>
        <ArrowRight
          className="practice-assignment-arrow"
          size={20}
          aria-hidden="true"
        />
      </div>
      <dl className="practice-assignment-facts">
        <div>
          <dt>Sessions</dt>
          <dd>{assignment.requiredSessions}</dd>
        </div>
        {assignment.dueOn && (
          <div>
            <dt>Due</dt>
            <dd>
              <time dateTime={assignment.dueOn}>
                {assignmentDate(assignment.dueOn)}
              </time>
            </dd>
          </div>
        )}
        {hasTarget && (
          <div>
            <dt>Target per session</dt>
            <dd>{formatDrillTarget(assignment, assignment.protocol)}</dd>
          </div>
        )}
      </dl>
    </Link>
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
  const noActive =
    feed.isSuccess && !feed.hasNextPage && !active.length && !invalid;
  return (
    <section className="player-practice-view" aria-label="My assignments">
      {active.length > 0 && (
        <section aria-labelledby="active-practice-heading">
          <h2 id="active-practice-heading">From your coach</h2>
          <ul className="practice-assignment-grid">
            {active.map(({ assignment }) => (
              <li key={assignment.id}>
                <ActiveAssignment assignment={assignment} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {noActive && (
        <div className="player-practice-empty">
          <div>
            <h2>
              {past.length
                ? "No active assignments"
                : "No assignments this season"}
            </h2>
            <p>Pick a drill for your next practice session.</p>
          </div>
          <Link className="button button-primary" to={playerDrillLibraryPath}>
            Browse drills <ArrowRight size={17} aria-hidden="true" />
          </Link>
        </div>
      )}
      {past.length > 0 && (
        <section aria-labelledby="past-practice-heading">
          <h2 id="past-practice-heading">Past assignments</h2>
          <ul className="player-practice-list">
            {past.map(({ assignment, status }) => (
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
            ))}
          </ul>
        </section>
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
    <section className="player-practice-view" aria-label="Drill library">
      {feed.isSuccess && !feed.hasNextPage && !rows.length && !invalid && (
        <p className="player-practice-empty">No drills are available.</p>
      )}
      {rows.length > 0 && (
        <div className="practice-skill-grid">
          {drillCategorySchema.options.map((category) => {
            const drills = rows.filter((drill) => drill.category === category);
            if (drills.length === 0) return null;
            const Icon = skillIcons[category];
            return (
              <section className="practice-skill-group" key={category}>
                <h2 className="practice-skill-heading">
                  <span className="practice-skill-icon">
                    <Icon size={19} aria-hidden="true" />
                  </span>
                  {drillCategoryLabels[category]}
                </h2>
                <ul className="player-practice-list">
                  {drills.map((drill) => (
                    <li key={drill.id}>
                      <Link to={playerDrillPath(drill.id)}>
                        <span>
                          <strong>{drill.title}</strong>
                        </span>
                        <ChevronRight size={17} aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
      <ListFeedback query={feed} name="drills" invalid={invalid} />
    </section>
  );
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
    <section className="player-practice-view" aria-label="My sessions">
      {feed.isSuccess && !feed.hasNextPage && !rows.length && !invalid && (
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
