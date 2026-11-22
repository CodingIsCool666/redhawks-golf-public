import { useQueries, useQuery } from "@tanstack/react-query";
import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
  RefreshCw,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { DrillResults } from "../../application/golf/drillResults";
import { demoTeamId } from "../../application/identity/repository";
import type { DrillAssignment } from "../../domain/golf/drillAssignment";
import {
  coachPlanLines,
  planAssignments,
  planSummary,
  practiceWeek,
} from "../../domain/golf/practicePlan";
import { useTeamDate } from "../useTeamDate";
import { coachPlayerPath } from "../practice/coachPlayerPaths";
import type { CoachAssignmentServices } from "./DrillAssignmentEditor";
import { readAssignmentRoster } from "./assignmentPresentation";
import { assignmentPath } from "./assignmentPaths";
import { sessionScore } from "./drillPresentation";
import { PracticeMeter, weekRange } from "./PracticeMeter";

type Props = CoachAssignmentServices & {
  assignments: DrillAssignment[];
  seasonId: string;
  timeZone: string;
  results: DrillResults;
  invalid: boolean;
  refreshing: boolean;
  refreshList: () => void;
  loadMore: (() => void) | null;
};

export function CoachPracticeWeek(props: Props) {
  const [open, setOpen] = useState(false);
  const week = practiceWeek(useTeamDate(props.timeZone));
  return (
    <section className="coach-week" aria-label="Weekly practice">
      <div className="plan-sheet">
        <button
          type="button"
          className="week-toggle"
          aria-expanded={open}
          aria-controls="coach-week-roster"
          onClick={() => setOpen(!open)}
        >
          <CalendarDays aria-hidden="true" size={21} />
          <span>
            Weekly overview<small>{weekRange(week)}</small>
          </span>
          <ChevronDown aria-hidden="true" size={20} />
        </button>
        <div id="coach-week-roster" hidden={!open}>
          {open && <WeekRoster {...props} week={week} />}
        </div>
      </div>
    </section>
  );
}

function WeekRoster({
  uid,
  seasonId,
  assignments,
  repository,
  identity,
  results,
  week,
  loadMore,
  invalid,
  refreshList,
  refreshing,
}: Props & { week: ReturnType<typeof practiceWeek> }) {
  const [limit, setLimit] = useState(4);
  const plan = planAssignments(assignments, week);
  const visible = plan.slice(0, limit);
  const scope = ["drill-assignments", demoTeamId, uid, "week", seasonId];
  const roster = useQuery({
    queryKey: [...scope, "roster"],
    queryFn: () => readAssignmentRoster(identity),
    enabled: !!visible.length,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
  });
  const reads = useQueries({
    queries: visible.map((assignment) => ({
      queryKey: [...scope, "assignment", assignment.id],
      queryFn: async () => {
        const [members, scores] = await Promise.all([
          repository.listMembers(assignment.id),
          results.readProgress(seasonId, { assignmentId: assignment.id }),
        ]);
        return { members, scores };
      },
      refetchOnMount: "always" as const,
      refetchOnWindowFocus: false,
    })),
  });
  const entries = roster.isSuccess ? roster.data : [];
  const byId = new Map(entries.map((player) => [player.uid, player]));
  const checked = visible.map((assignment, index) => {
    const data = reads[index]?.data;
    if (
      !data ||
      data.members.invalidCount ||
      data.scores.truncated ||
      data.scores.invalidCount
    )
      return null;
    return coachPlanLines(
      assignment,
      data.members.records,
      byId,
      data.scores.records,
      week,
    );
  });
  const loading =
    refreshing || roster.isFetching || reads.some((read) => read.isFetching);
  const paused = roster.isPaused || reads.some((read) => read.isPaused);
  const failed =
    invalid || roster.isError || reads.some((read) => read.isError);
  const review = checked.includes(null);
  const more = plan.length > limit;
  const ready = !loading && !paused && !failed && !review && !loadMore && !more;
  const players = ready
    ? entries.flatMap((player) => {
        const lines = checked.flatMap((group) => group?.get(player.uid) ?? []);
        return lines.length
          ? [{ player, lines, summary: planSummary(lines) }]
          : [];
      })
    : [];
  const complete = players.filter((row) => row.summary.complete).length;
  const team = planSummary(players.flatMap((row) => row.lines));
  function refresh() {
    refreshList();
    if (visible.length) void roster.refetch();
    for (const read of reads) void read.refetch();
  }
  return (
    <>
      {!ready && (
        <div className="plan-note">
          {paused ? (
            <p role="status">Reconnect to check this week’s practice.</p>
          ) : loading ? (
            <p role="status">Checking assignments and sessions…</p>
          ) : failed ? (
            <p role="alert">The practice overview couldn’t be loaded.</p>
          ) : review ? (
            <p role="alert">
              Some assignment records need review before the team totals can be
              shown.
            </p>
          ) : (
            <button
              className="text-link"
              onClick={
                more ? () => setLimit(limit + 4) : (loadMore ?? undefined)
              }
            >
              Load more assignments for team totals
            </button>
          )}
        </div>
      )}
      {ready &&
        (players.length ? (
          <>
            <PracticeMeter
              label="Team on-time plan progress"
              value={team.credit}
              total={team.required}
            >
              <strong>
                {team.credit} of {team.required}{" "}
                {team.required === 1 ? "session" : "sessions"} on time
              </strong>
              <p>{team.logged} logged this week</p>
              <p>
                {complete} of {players.length}{" "}
                {players.length === 1 ? "plan" : "plans"} complete
              </p>
            </PracticeMeter>
            <div className="week-columns" aria-hidden="true">
              <span>Player</span>
              <span>On time</span>
              <span>Target met</span>
            </div>
            {players.map(({ player, summary, lines }) => (
              <details key={player.uid} className="week-player">
                <summary className="week-columns">
                  <span>
                    {player.displayName}
                    <small>{summary.logged} this week</small>
                  </span>
                  <span data-complete={summary.complete}>
                    <span className="sr-only">On time </span>
                    <span className="plan-score">
                      {summary.credit}/{summary.required}
                    </span>
                  </span>
                  <span>
                    <span className="sr-only">Target met this week </span>
                    {summary.targeted ? (
                      <span className="plan-score">
                        {summary.hits}/{summary.targeted}
                      </span>
                    ) : (
                      <>
                        <span aria-hidden="true">—</span>
                        <span className="sr-only">No scored targets</span>
                      </>
                    )}
                  </span>
                  <ChevronDown size={16} aria-hidden="true" />
                </summary>
                <div className="week-breakdown">
                  {lines.map(({ assignment, weekly, credit, late }) => {
                    const first = weekly.at(-1);
                    const last = weekly.at(0);
                    return (
                      <Link
                        key={assignment.id}
                        to={assignmentPath(assignment.id)}
                      >
                        <span>
                          <strong>{assignment.title}</strong>
                          <small>
                            {credit}/{assignment.requiredSessions} on time
                            {late > 0 ? " · " + late + " late" : ""}
                          </small>
                          <small>
                            {first && last
                              ? weekly.length > 1
                                ? "First " +
                                  sessionScore(first) +
                                  " → Latest " +
                                  sessionScore(last)
                                : "Latest " + sessionScore(last)
                              : "No sessions this week"}
                          </small>
                        </span>
                        <ChevronRight size={16} aria-hidden="true" />
                      </Link>
                    );
                  })}
                  <Link to={coachPlayerPath(player.uid, true)}>
                    Practice history{" "}
                    <ChevronRight size={16} aria-hidden="true" />
                  </Link>
                </div>
              </details>
            ))}
          </>
        ) : (
          <p className="plan-note">
            No active players have a drill in this week’s plan.
          </p>
        ))}
      <div className="plan-tools">
        {ready && players.length > 0 && (
          <p>
            On time counts from the start of each drill. Target met counts
            sessions with a target this week.
          </p>
        )}
        <button className="text-link" disabled={loading} onClick={refresh}>
          <RefreshCw aria-hidden="true" size={15} /> Refresh
        </button>
      </div>
    </>
  );
}
