import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState, type Ref } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import type { DrillAssignments } from "../../application/golf/assignments";
import { drillResultSourceSchema } from "../../domain/golf/drillResult";
import { localGolfDate } from "../../domain/golf/values";
import { GolfDate } from "../practice/ScorecardSummary";
import {
  assignmentStatusLabels,
  formatDrillTarget,
  assignmentWriteError,
} from "./assignmentPresentation";
import { DrillSessionEditor } from "./DrillSessionEditor";
import { drillCategoryLabels, sessionScore } from "./drillPresentation";
import {
  practiceQueryScope,
  type PlayerPracticeServices,
} from "./playerDrillWorkspace";
import {
  libraryReturnPath,
  playerAssignmentPath,
  playerDrillLibraryPath,
  playerPracticePath,
  playerSessionListPath,
  playerSessionPath,
} from "./playerDrillPaths";
import {
  PlayerDrillProgress,
  SavedAssignmentProgress,
} from "./PlayerDrillProgress";
import { LibraryActions, PlayerDrillGuide } from "./PlayerPracticePresentation";
import { useAssignmentInbox } from "./useAssignmentInbox";

export function LibrarySessionActions({
  drillId,
  logButton,
  onLog,
  ...services
}: Pick<PlayerPracticeServices, "uid" | "seasonId" | "assignments"> & {
  drillId: string;
  logButton: Ref<HTMLButtonElement>;
  onLog: () => void;
}) {
  // Browsing never starts a second assignment scan. A shortcut is just a
  // navigation hint: the assignment screen rechecks the release and player.
  const { feed, active, invalid } = useAssignmentInbox(services, "cached");
  const matches = active.filter(
    ({ assignment }) => assignment.drillId === drillId,
  );
  const complete = feed.isSuccess && !feed.hasNextPage && !invalid;
  const single =
    complete && matches.length === 1 ? matches[0]?.assignment : null;
  return (
    <LibraryActions
      assignmentPath={single ? playerAssignmentPath(single.id) : null}
    >
      {(!complete || matches.length > 1) && (
        <Link className="text-link" to={playerPracticePath}>
          {matches.length > 1 ? "Choose assignment" : "View assignments"}
        </Link>
      )}
      <button
        type="button"
        ref={logButton}
        className={
          matches.length > 0
            ? "button button-secondary"
            : "button button-primary"
        }
        onClick={onLog}
      >
        Log voluntary session
      </button>
    </LibraryActions>
  );
}

async function playerAssignment(
  assignments: DrillAssignments,
  uid: string,
  id: string,
) {
  const [assignment, link] = await Promise.all([
    assignments.getAssignment(id),
    assignments.getPlayerLink(id, uid),
  ]);
  if (
    !assignment ||
    !link ||
    link.playerId !== uid ||
    link.releaseNumber !== assignment.releaseNumber ||
    link.seasonId !== assignment.seasonId ||
    link.versionId !== assignment.versionId
  )
    return null;
  return { assignment, link };
}

function throughDate(seasonEnd: string, timeZone: string) {
  const today = localGolfDate(new Date(), timeZone);
  return today < seasonEnd ? today : seasonEnd;
}

export function PlayerDrillDetail({
  id,
  kind,
  uid,
  seasonId,
  season,
  timeZone,
  library,
  assignments,
  results,
}: PlayerPracticeServices & {
  id: string;
  kind: "library" | "assignment";
}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [logging, setLogging] = useState(false);
  const logButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const scope = practiceQueryScope(uid, seasonId);
  const detail = useQuery({
    queryKey: [...scope, kind, id],
    queryFn: async () => {
      if (kind === "assignment") {
        const owned = await playerAssignment(assignments, uid, id);
        if (!owned) return null;
        const { assignment, link } = owned;
        const drill = await library.getAvailableDrill(assignment.drillId);
        return {
          assigned: assignment,
          version: assignment.protocol,
          source: {
            assignmentId: id,
            seasonId: assignment.seasonId,
            drillId: assignment.drillId,
            versionId: assignment.versionId,
          },
          state:
            link.status === "cancelled"
              ? ("cancelled" as const)
              : assignment.status,
          available: Boolean(drill) && assignment.seasonId === seasonId,
        };
      }
      const drill = await library.getAvailableDrill(id);
      if (!drill) return null;
      const version = await library.getVersion(drill.currentVersionId);
      if (
        !version ||
        version.drillId !== id ||
        version.title !== drill.title ||
        version.category !== drill.category
      )
        return null;
      return {
        assigned: null,
        version,
        source: {
          assignmentId: null,
          seasonId,
          drillId: id,
          versionId: drill.currentVersionId,
        },
        state: "active" as const,
        available: true,
      };
    },
    refetchOnMount: "always",
    refetchOnWindowFocus: !logging,
  });
  const drill = detail.data;
  const title = drill?.version.title;
  useEffect(() => {
    if (title) heading.current?.focus();
  }, [title]);
  const through = throughDate(season.endsOn, timeZone);
  const from =
    drill?.assigned && drill.assigned.startsOn > season.startsOn
      ? drill.assigned.startsOn
      : season.startsOn;
  const canLog =
    detail.isSuccess &&
    drill?.available &&
    drill.state === "active" &&
    through >= from;
  return (
    <>
      <Link
        className="back-link"
        to={
          kind === "library"
            ? libraryReturnPath(playerDrillLibraryPath, params)
            : playerPracticePath
        }
      >
        <ArrowLeft size={16} aria-hidden="true" />
        {kind === "library" ? "Drill library" : "Assignments"}
      </Link>
      {!drill && !detail.isSuccess && (
        <h1>{kind === "assignment" ? "Coach assignment" : "Practice drill"}</h1>
      )}
      {detail.isPending && <p role="status">Loading the drill…</p>}
      {detail.isError && (
        <div className="drill-query-note">
          <p role="alert">The drill couldn’t be opened.</p>
          <button className="text-link" onClick={() => void detail.refetch()}>
            Try again
          </button>
        </div>
      )}
      {detail.isSuccess && !drill && <h1>This drill is unavailable</h1>}
      {drill && (
        <>
          <header className="practice-heading player-drill-heading">
            <div>
              <p className="practice-overline">
                {drill.assigned && "Coach assignment · "}
                {drillCategoryLabels[drill.version.category]} · Version{" "}
                {drill.version.versionNumber}
              </p>
              <h1 tabIndex={-1} ref={heading}>
                {drill.version.title}
              </h1>
            </div>
            {canLog && !logging && !drill.assigned && (
              <LibrarySessionActions
                uid={uid}
                seasonId={seasonId}
                assignments={assignments}
                drillId={id}
                logButton={logButton}
                onLog={() => setLogging(true)}
              />
            )}
            {canLog && !logging && drill.assigned && (
              <button
                className="button button-primary"
                ref={logButton}
                onClick={() => setLogging(true)}
              >
                Log session
              </button>
            )}
          </header>
          {drill.assigned && !canLog && (
            <p className="player-practice-notice">
              {drill.state !== "active" ? (
                assignmentStatusLabels[drill.state]
              ) : !drill.available ? (
                "This assignment is read-only."
              ) : through < from ? (
                <>
                  Practice opens <GolfDate value={from} />.
                </>
              ) : (
                "The drill’s availability couldn’t be checked."
              )}
            </p>
          )}
          {canLog && logging && (
            <DrillSessionEditor
              uid={uid}
              results={results}
              source={drill.source}
              dueOn={drill.assigned?.dueOn ?? null}
              measurementType={drill.version.measurementType}
              attempts={drill.version.attemptsRequired}
              from={from}
              through={through}
              previous={null}
              saved={async (result) => {
                await client.invalidateQueries({
                  queryKey: scope,
                  refetchType: "none",
                });
                navigate(playerSessionPath(result.id), {
                  state: { saved: true },
                });
              }}
              cancel={() => {
                setLogging(false);
                requestAnimationFrame(() => logButton.current?.focus());
              }}
            />
          )}
          <dl className="assignment-facts player-drill-facts">
            {!drill.assigned && (
              <div>
                <dt>
                  {drill.version.attemptsRequired === null
                    ? "Scoring"
                    : "Attempts"}
                </dt>
                <dd>{drill.version.attemptsRequired ?? "Total strokes"}</dd>
              </div>
            )}
            <div>
              <dt>Target</dt>
              <dd>
                {formatDrillTarget(
                  drill.assigned ?? drill.version,
                  drill.version,
                )}
              </dd>
            </div>
            {drill.assigned && (
              <div>
                <dt>Due</dt>
                <dd>
                  {drill.assigned.dueOn ? (
                    <GolfDate value={drill.assigned.dueOn} />
                  ) : (
                    "No due date"
                  )}
                </dd>
              </div>
            )}
            {drill.version.estimatedMinutes !== null && (
              <div>
                <dt>Est. per session</dt>
                <dd>{drill.version.estimatedMinutes} min</dd>
              </div>
            )}
          </dl>
          <PlayerDrillGuide protocol={drill.version}>
            {detail.isSuccess &&
              drill.source.seasonId === seasonId &&
              !logging && (
                <PlayerDrillProgress
                  uid={uid}
                  series={{
                    ...drill.version,
                    seasonId: drill.source.seasonId,
                    versionId: drill.source.versionId,
                  }}
                  assignment={drill.assigned}
                  from={season.startsOn}
                  through={through}
                  results={results}
                />
              )}
          </PlayerDrillGuide>
        </>
      )}
    </>
  );
}

export function PlayerSessionDetail({
  id,
  uid,
  seasonId,
  season,
  timeZone,
  results,
  library,
  assignments,
}: PlayerPracticeServices & { id: string }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const { state }: { state: unknown } = useLocation();
  const savedMessage =
    state &&
    typeof state === "object" &&
    "saved" in state &&
    state.saved === true
      ? "Session saved."
      : "";
  const [message, setMessage] = useState(savedMessage);
  const [mode, setMode] = useState<
    { kind: "edit" } | { kind: "remove"; revision: number } | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showProgress, setShowProgress] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const confirmation = useRef<HTMLHeadingElement>(null);
  const scope = practiceQueryScope(uid, seasonId);
  const query = useQuery({
    queryKey: [...scope, "session", id],
    queryFn: () => results.getResult(id),
    refetchOnMount: "always",
    refetchOnWindowFocus: mode === null,
  });
  const session =
    query.data?.recordState === "active" && query.data.playerId === uid
      ? query.data
      : null;
  const sessionId = session?.id;
  useEffect(() => {
    if (sessionId) heading.current?.focus();
  }, [sessionId]);
  const available = useQuery({
    queryKey: [...scope, "session-access", id],
    enabled: Boolean(session && session.seasonId === seasonId),
    queryFn: async () => {
      if (
        !session ||
        session.seasonId !== seasonId ||
        !(await library.getAvailableDrill(session.drillId))
      )
        return null;
      if (session.assignmentId === null)
        return { from: season.startsOn, dueOn: null, assignment: null };
      const owned = await playerAssignment(
        assignments,
        uid,
        session.assignmentId,
      );
      if (
        !owned ||
        owned.assignment.status !== "active" ||
        owned.link.status !== "active"
      )
        return null;
      return {
        from: owned.assignment.startsOn,
        dueOn: owned.assignment.dueOn,
        assignment: owned.assignment,
      };
    },
    refetchOnMount: "always",
  });
  const through = throughDate(season.endsOn, timeZone);
  const editAccess =
    query.isSuccess &&
    available.isSuccess &&
    available.data !== null &&
    through >= available.data.from
      ? available.data
      : null;
  async function remove() {
    if (!session || mode?.kind !== "remove" || busy || !editAccess) return;
    setBusy(true);
    setError("");
    try {
      await results.removeResult(uid, session.id, mode.revision);
      await client.invalidateQueries({ queryKey: scope });
      navigate(playerSessionListPath, {
        replace: true,
        state: { removed: true },
      });
    } catch (failure) {
      setError(assignmentWriteError(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Link className="back-link" to={playerSessionListPath}>
        <ArrowLeft size={16} aria-hidden="true" /> Sessions
      </Link>
      {!session && !query.isSuccess && <h1>Practice session</h1>}
      {query.isPending && <p role="status">Loading the session…</p>}
      {query.isError && (
        <div className="drill-query-note">
          <p role="alert">This session couldn’t be opened.</p>
          <button className="text-link" onClick={() => void query.refetch()}>
            Try again
          </button>
        </div>
      )}
      {query.isSuccess && !session && <h1>This session is unavailable</h1>}
      {session && (
        <>
          <header className="practice-heading player-drill-heading">
            <div>
              <p className="practice-overline">
                {session.assignmentId
                  ? "Coach assignment"
                  : "Voluntary practice"}{" "}
                · <GolfDate value={session.performedOn} />
              </p>
              <h1 ref={heading} tabIndex={-1}>
                {session.drillTitle}
              </h1>
            </div>
          </header>
          {message && (
            <p className="assignment-result" role="status">
              {message}
            </p>
          )}
          <div className="player-session-score">
            <span>Session score</span>
            <strong>{sessionScore(session)}</strong>
          </div>
          {message && mode === null && editAccess?.assignment && (
            <SavedAssignmentProgress
              assignment={editAccess.assignment}
              session={session}
              results={results}
              from={season.startsOn}
              through={through}
            />
          )}
          {session.assignmentId &&
            session.seasonId === seasonId &&
            mode === null && (
              <Link
                className="text-link session-assignment-link"
                to={playerAssignmentPath(session.assignmentId)}
              >
                View assignment
              </Link>
            )}
          {session.notes && (
            <details className="assignment-protocol player-session-notes">
              <summary>
                Session notes
                <ChevronDown size={17} aria-hidden="true" />
              </summary>
              <p>{session.notes}</p>
            </details>
          )}
          {session.seasonId === seasonId && available.isPending && (
            <p role="status">Checking session access…</p>
          )}
          {available.isError && (
            <p role="alert">
              Editing access couldn’t be checked.{" "}
              <button
                className="text-link"
                onClick={() => void available.refetch()}
              >
                Try again
              </button>
            </p>
          )}
          {((available.isSuccess && !editAccess) ||
            session.seasonId !== seasonId) && (
            <p className="player-practice-notice">This session is read-only.</p>
          )}
          {editAccess && mode === null && (
            <div className="drill-actions assignment-detail-actions">
              <button
                className="button button-secondary"
                id="edit-drill-session"
                onClick={() => {
                  setMode({ kind: "edit" });
                  setMessage("");
                }}
              >
                Edit session
              </button>
              <button
                className="text-link"
                id="remove-drill-session"
                onClick={() => {
                  setMode({ kind: "remove", revision: session.revision });
                  setMessage("");
                  requestAnimationFrame(() => confirmation.current?.focus());
                }}
              >
                Remove session
              </button>
            </div>
          )}
          {editAccess && mode?.kind === "edit" && (
            <DrillSessionEditor
              uid={uid}
              results={results}
              source={drillResultSourceSchema.parse({
                seasonId: session.seasonId,
                drillId: session.drillId,
                versionId: session.versionId,
                assignmentId: session.assignmentId,
              })}
              measurementType={session.measurementType}
              attempts={session.attempts}
              from={editAccess.from}
              dueOn={editAccess.dueOn}
              through={through}
              previous={session}
              saved={async () => {
                await client.invalidateQueries({ queryKey: scope });
                setMode(null);
                setMessage("Session updated.");
                heading.current?.focus();
              }}
              cancel={() => {
                setMode(null);
                requestAnimationFrame(() =>
                  document.getElementById("edit-drill-session")?.focus(),
                );
              }}
            />
          )}
          {editAccess && mode?.kind === "remove" && (
            <section
              className="assignment-review drill-archive-confirmation"
              aria-labelledby="remove-session-confirmation"
            >
              <h2
                id="remove-session-confirmation"
                tabIndex={-1}
                ref={confirmation}
              >
                Remove this session?
              </h2>
              <p>Your score and notes will be removed from practice history.</p>
              {error && (
                <p className="identity-error" role="alert">
                  {error}
                </p>
              )}
              <div className="drill-actions">
                <button
                  className="button button-primary"
                  disabled={busy}
                  onClick={() => void remove()}
                >
                  {busy ? "Removing…" : "Confirm removal"}
                </button>
                <button
                  className="button button-secondary"
                  disabled={busy}
                  onClick={() => {
                    setError("");
                    setMode(null);
                    requestAnimationFrame(() =>
                      document.getElementById("remove-drill-session")?.focus(),
                    );
                  }}
                >
                  Keep session
                </button>
              </div>
            </section>
          )}
          {session.seasonId === seasonId && mode === null && (
            <details
              className="assignment-protocol"
              open={showProgress}
              onToggle={(event) => setShowProgress(event.currentTarget.open)}
            >
              <summary>
                Compare sessions
                <ChevronDown size={17} aria-hidden="true" />
              </summary>
              {showProgress && (
                <PlayerDrillProgress
                  uid={uid}
                  series={{
                    seasonId,
                    versionId: session.versionId,
                    drillId: session.drillId,
                    title: session.drillTitle,
                    measurementType: session.measurementType,
                    attemptsRequired: session.attempts,
                  }}
                  assignment={null}
                  from={season.startsOn}
                  through={through}
                  results={results}
                />
              )}
            </details>
          )}
        </>
      )}
    </>
  );
}
