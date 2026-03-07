import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { Fragment, useState } from "react";
import type { DrillAssignments } from "../../application/golf/assignments";
import type { DrillResults } from "../../application/golf/drillResults";
import {
  demoTeamId,
  type IdentityRepository,
} from "../../application/identity/repository";
import type { DrillAssignment } from "../../domain/golf/drillAssignment";
import {
  chronologicalDrillSessions,
  isLateDrillSession,
  meetsDrillTarget,
  teamDrillAssignmentProgress,
} from "../../domain/golf/drillProgress";
import type { DrillResult } from "../../domain/golf/drillResult";
import { assignmentDate, readAssignmentRoster } from "./assignmentPresentation";
import { sessionScore } from "./drillPresentation";
import "./drillProgress.css";

export function CoachAssignmentProgress({
  assignment,
  uid,
  identity,
  repository,
  results,
  through,
  canManage,
  reviewCancellation,
}: {
  assignment: DrillAssignment;
  uid: string;
  identity: IdentityRepository;
  repository: DrillAssignments;
  results: DrillResults;
  through: string | null;
  canManage: boolean;
  reviewCancellation: (
    playerId: string,
    name: string,
    from: HTMLElement,
  ) => void;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const scope = ["drill-assignments", demoTeamId, uid];
  const roster = useQuery({
    queryKey: [...scope, "roster", assignment.id],
    queryFn: async () => {
      const [links, entries] = await Promise.all([
        repository.listMembers(assignment.id),
        readAssignmentRoster(identity),
      ]);
      const byId = new Map(entries.map((entry) => [entry.uid, entry]));
      const rows = links.records.map((link) => ({
        link,
        player: byId.get(link.playerId),
      }));
      rows.sort(
        (a, b) =>
          (a.player?.displayName ?? "").localeCompare(
            b.player?.displayName ?? "",
            "en",
          ) || a.link.playerId.localeCompare(b.link.playerId, "en"),
      );
      return { rows, invalidCount: links.invalidCount };
    },
    refetchOnMount: "always",
  });
  const progress = useQuery({
    queryKey: [...scope, "progress", assignment.id, assignment.seasonId],
    queryFn: () =>
      results.readProgress(assignment.seasonId, {
        assignmentId: assignment.id,
      }),
    enabled: through !== null,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
  });
  const rosterRows = roster.isSuccess ? roster.data.rows : [];
  const reviewed =
    progress.isSuccess && through !== null
      ? chronologicalDrillSessions(
          progress.data.records,
          {
            ...assignment.protocol,
            seasonId: assignment.seasonId,
            versionId: assignment.versionId,
          },
          { from: assignment.startsOn, through },
        )
      : null;
  const rosterNeedsReview =
    Boolean(roster.data?.invalidCount) ||
    (roster.isSuccess && rosterRows.length === 0) ||
    rosterRows.some(
      ({ link, player }) =>
        link.seasonId !== assignment.seasonId ||
        link.versionId !== assignment.versionId ||
        link.releaseNumber !== assignment.releaseNumber ||
        (link.status === "active" && !player),
    );
  const totals =
    roster.isSuccess && reviewed
      ? teamDrillAssignmentProgress(
          assignment,
          rosterRows.map(({ link, player }) => ({
            playerId: link.playerId,
            eligible: player?.active === true && link.status === "active",
          })),
          reviewed.sessions,
        )
      : null;
  const needsReview = Boolean(
    rosterNeedsReview ||
    progress.data?.truncated ||
    progress.data?.invalidCount ||
    reviewed?.invalidCount ||
    totals?.invalidCount,
  );
  const confirmed = needsReview ? null : totals;
  const updating = roster.isFetching || progress.isFetching;
  const canRefresh = through !== null && !updating;

  return (
    <section
      className="assignment-roster"
      aria-labelledby="assigned-player-heading"
    >
      <div className="drill-progress-heading">
        <h2 id="assigned-player-heading">Assigned players</h2>
        <button
          className="text-link drill-refresh"
          disabled={!canRefresh}
          onClick={() => {
            void Promise.all([roster.refetch(), progress.refetch()]);
          }}
        >
          <RefreshCw size={15} aria-hidden="true" /> Refresh progress
        </button>
      </div>
      {(roster.isPending || (through !== null && progress.isPending)) && (
        <p role="status">Loading assignment progress…</p>
      )}
      {(roster.isError || progress.isError || needsReview) && (
        <p className="drill-progress-error" role="alert">
          {roster.isError
            ? "Assigned players couldn’t be loaded."
            : progress.isError
              ? "Session progress couldn’t be loaded."
              : "Some records need review before completion can be shown."}
        </p>
      )}
      {confirmed && (
        <div className="drill-team-meter" aria-live="polite">
          {confirmed.active > 0 ? (
            <>
              <p>
                <strong>{confirmed.complete}</strong> of {confirmed.active}{" "}
                active players complete
              </p>
              <progress
                aria-label="Team assignment completion"
                max={confirmed.active}
                value={confirmed.complete}
              />
            </>
          ) : (
            <p className="muted">No active players in this assignment.</p>
          )}
        </div>
      )}
      {rosterRows.length > 0 && (
        <table className="drill-progress-table">
          <caption className="sr-only">Completion by assigned player</caption>
          <thead>
            <tr>
              <th scope="col">Player</th>
              <th scope="col">On time</th>
              <th scope="col">Late</th>
              <th scope="col">Target met</th>
            </tr>
          </thead>
          <tbody>
            {rosterRows.map(({ link, player }) => {
              const name = player?.displayName ?? "Player record unavailable";
              const record = confirmed?.rows.get(link.playerId);
              const opened = expanded === link.playerId;
              const datesId = `assignment-session-dates-${link.playerId}`;
              const canCancel =
                canManage && link.status === "active" && player?.active;
              return (
                <Fragment key={link.playerId}>
                  <tr>
                    <th scope="row">
                      <strong>{name}</strong>
                      {(!player?.active || link.status === "cancelled") && (
                        <small>
                          {link.status === "cancelled"
                            ? "Cancelled"
                            : player
                              ? "Access revoked"
                              : "Roster record missing"}
                        </small>
                      )}
                      {(Boolean(record?.sessions.length) || canCancel) && (
                        <div className="drill-roster-actions">
                          {Boolean(record?.sessions.length) && (
                            <button
                              type="button"
                              className="text-link"
                              aria-label={`Session dates for ${name}`}
                              aria-expanded={opened}
                              aria-controls={datesId}
                              onClick={() =>
                                setExpanded(opened ? null : link.playerId)
                              }
                            >
                              Dates
                            </button>
                          )}
                          {canCancel && (
                            <button
                              type="button"
                              className="text-link"
                              id={`cancel-assignment-${link.playerId}`}
                              aria-label={`Cancel for ${name}`}
                              onClick={(event) =>
                                reviewCancellation(
                                  link.playerId,
                                  name,
                                  event.currentTarget,
                                )
                              }
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      )}
                    </th>
                    <td>
                      {record ? (
                        <>
                          {record.onTime}/{assignment.requiredSessions}
                        </>
                      ) : (
                        <MissingMetric />
                      )}
                      {record?.complete ? (
                        <small className="drill-complete">Complete</small>
                      ) : (
                        record?.sessions.length === 0 && (
                          <small>Not started</small>
                        )
                      )}
                    </td>
                    <td>{record?.late ?? <MissingMetric />}</td>
                    <td>
                      {record?.targetHits != null &&
                      record.sessions.length > 0 ? (
                        `${record.targetHits}/${record.sessions.length}`
                      ) : (
                        <MissingMetric
                          label={
                            record?.targetHits === null
                              ? "No target"
                              : record
                                ? "No sessions"
                                : undefined
                          }
                        />
                      )}
                    </td>
                  </tr>
                  {Boolean(record?.sessions.length) && (
                    <tr
                      className="drill-date-row"
                      id={datesId}
                      hidden={!opened}
                    >
                      <td colSpan={4}>
                        {opened && record && (
                          <SessionDates
                            assignment={assignment}
                            sessions={record.sessions}
                          />
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

function MissingMetric({ label = "Unavailable" }: { label?: string }) {
  return (
    <>
      <span className="sr-only">{label}</span>
      <span aria-hidden="true">—</span>
    </>
  );
}

function SessionDates({
  assignment,
  sessions,
}: {
  assignment: DrillAssignment;
  sessions: DrillResult[];
}) {
  const [visible, setVisible] = useState(5);
  return (
    <>
      <ul
        className="drill-coach-session-dates"
        aria-label="Session dates and scores"
      >
        {sessions.slice(0, visible).map((session) => (
          <li key={session.id}>
            <time dateTime={session.performedOn}>
              {assignmentDate(session.performedOn)}
            </time>
            <strong>{sessionScore(session)}</strong>
            {isLateDrillSession(session, assignment) && (
              <small className="drill-late">Late</small>
            )}
            {meetsDrillTarget(session, assignment) && (
              <small className="drill-complete">Target met</small>
            )}
          </li>
        ))}
      </ul>
      {sessions.length > visible && (
        <button className="text-link" onClick={() => setVisible(visible + 10)}>
          Show more dates
        </button>
      )}
    </>
  );
}
