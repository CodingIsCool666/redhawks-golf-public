import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ArrowLeft, ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import { publishDrillAssignment } from "../../application/golf/assignments";
import type { DrillResults } from "../../application/golf/drillResults";
import type { DrillLibrary } from "../../application/golf/drills";
import { demoTeamId } from "../../application/identity/repository";
import { assignmentIdSchema } from "../../domain/golf/drillAssignment";
import { CoachPracticeNav } from "./CoachPracticeNav";
import type {
  AssignmentPreparation,
  DrillAssignment,
} from "../../domain/golf/drillAssignment";
import { documentIdSchema, localGolfDate } from "../../domain/golf/values";
import {
  assignmentPath,
  assignmentsPath,
  drillLibraryPath,
} from "./assignmentPaths";
import {
  assignmentDate,
  assignmentStatusLabels,
  formatDrillTarget,
  assignmentWriteError,
} from "./assignmentPresentation";
import { CoachAssignmentProgress } from "./CoachAssignmentProgress";
import { CoachPracticeWeek } from "./CoachPracticeWeek";
import type { CoachAssignmentServices } from "./DrillAssignmentEditor";
import { DrillAssignmentEditor } from "./DrillAssignmentEditor";
import { DrillInstructions } from "./DrillInstructions";
import "./assignmentWorkspace.css";
import "./drillLibrary.css";

export function CoachAssignments({
  library,
  results,
  ...services
}: CoachAssignmentServices & { library: DrillLibrary; results: DrillResults }) {
  return (
    <Routes>
      <Route
        index
        element={<AssignmentList {...services} results={results} />}
      />
      <Route
        path="new/:drillId"
        element={<NewAssignmentRoute {...services} library={library} />}
      />
      <Route
        path=":id"
        element={<AssignmentDetailRoute {...services} results={results} />}
      />
      <Route path="*" element={<Navigate to={assignmentsPath} replace />} />
    </Routes>
  );
}

function NewAssignmentRoute(
  props: CoachAssignmentServices & { library: DrillLibrary },
) {
  const parsed = documentIdSchema.safeParse(useParams().drillId);
  return parsed.success ? (
    <DrillAssignmentEditor {...props} id={parsed.data} />
  ) : (
    <Navigate to={drillLibraryPath} replace />
  );
}

function AssignmentDetailRoute(
  props: CoachAssignmentServices & { results: DrillResults },
) {
  const parsed = assignmentIdSchema.safeParse(useParams().id);
  return parsed.success ? (
    <AssignmentDetail {...props} id={parsed.data} />
  ) : (
    <Navigate to={assignmentsPath} replace />
  );
}

function AssignmentList({
  uid,
  identity,
  repository,
  results,
}: CoachAssignmentServices & { results: DrillResults }) {
  const scope = ["drill-assignments", demoTeamId, uid];
  const access = useQuery({
    queryKey: [...scope, "team"],
    queryFn: () => identity.getTeamContext(),
  });
  const preparation = useQuery({
    queryKey: [...scope, "preparation"],
    queryFn: () => repository.getPreparation(),
    refetchOnMount: "always",
  });
  const seasonId = access.data?.team.activeSeasonId;
  const assignments = useInfiniteQuery({
    queryKey: [...scope, "list", seasonId],
    queryFn: ({ pageParam }) => {
      if (!seasonId) throw new Error("No active season.");
      return repository.listAssignments(seasonId, pageParam);
    },
    enabled: Boolean(seasonId && access.data?.season),
    initialPageParam: null as number | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchOnMount: "always",
  });
  const rows = assignments.data?.pages.flatMap((page) => page.records) ?? [];
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <>
      <header className="page-heading assignment-heading drill-page-heading">
        <div>
          {access.data?.season && (
            <p className="page-context coach-practice-context">
              {access.data.season.name}
            </p>
          )}
          <h1 ref={heading} tabIndex={-1}>
            Assignments
          </h1>
        </div>
      </header>
      <CoachPracticeNav />
      {preparation.isPending && (
        <p role="status">Checking for unfinished preparation…</p>
      )}
      {preparation.isError && (
        <div className="drill-query-note">
          <p role="alert">The unfinished preparation couldn’t be checked.</p>
          <button
            className="text-link"
            onClick={() => void preparation.refetch()}
          >
            Try again
          </button>
        </div>
      )}
      {preparation.data && (
        <PreparationPanel
          key={preparation.data.assignmentId}
          uid={uid}
          repository={repository}
          preparation={preparation.data}
        />
      )}
      {(access.isPending || (seasonId && assignments.isPending)) && (
        <p role="status">Loading assignments…</p>
      )}
      {(access.isError || assignments.isError) && (
        <div className="drill-query-note">
          <p role="alert">Assignments couldn’t be loaded.</p>
          <button
            className="text-link"
            onClick={() =>
              void (access.isError ? access : assignments).refetch()
            }
          >
            Try again
          </button>
        </div>
      )}
      {access.isSuccess && !access.data?.season && (
        <p className="muted">No season is active.</p>
      )}
      {assignments.data?.pages.some((page) => page.invalidCount > 0) && (
        <p role="alert">Some assignments need review.</p>
      )}
      {assignments.isSuccess && rows.length === 0 && (
        <section className="assignment-empty">
          <h2>No assignments this season</h2>
          <p>Choose a drill from the library to assign it to players.</p>
          <Link className="button button-primary" to={drillLibraryPath}>
            Browse drills
          </Link>
        </section>
      )}
      {seasonId && access.data?.season && rows.length > 0 && (
        <CoachPracticeWeek
          key={seasonId}
          seasonId={seasonId}
          uid={uid}
          identity={identity}
          repository={repository}
          results={results}
          timeZone={access.data.team.timezone}
          assignments={rows}
          invalid={
            !assignments.isSuccess ||
            assignments.data.pages.some((page) => page.invalidCount > 0)
          }
          refreshing={assignments.isFetching}
          refreshList={() => void assignments.refetch()}
          loadMore={
            assignments.hasNextPage
              ? () => void assignments.fetchNextPage()
              : null
          }
        />
      )}
      {rows.length > 0 && (
        <ul className="assignment-list">
          {rows.map((assignment) => (
            <li key={assignment.id}>
              <Link to={assignmentPath(assignment.id)}>
                <span>
                  <strong>{assignment.title}</strong>
                  <small>
                    Version {assignment.protocol.versionNumber} ·{" "}
                    {assignment.requiredSessions}{" "}
                    {assignment.requiredSessions === 1 ? "session" : "sessions"}
                  </small>
                </span>
                <span className="assignment-list-deadline">
                  {assignment.dueOn ? (
                    <>
                      Due{" "}
                      <time dateTime={assignment.dueOn}>
                        {assignmentDate(assignment.dueOn)}
                      </time>
                    </>
                  ) : (
                    "No due date"
                  )}
                </span>
                <span
                  className="assignment-status"
                  data-status={assignment.status}
                >
                  {assignmentStatusLabels[assignment.status]}
                </span>
                <ChevronRight size={17} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {assignments.hasNextPage && (
        <button
          className="text-link"
          disabled={assignments.isFetchingNextPage}
          onClick={() => void assignments.fetchNextPage()}
        >
          Load more assignments
        </button>
      )}
    </>
  );
}

function PreparationPanel({
  uid,
  repository,
  preparation,
}: Pick<CoachAssignmentServices, "uid" | "repository"> & {
  preparation: AssignmentPreparation;
}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const discardHeading = useRef<HTMLHeadingElement>(null);
  const discardButton = useRef<HTMLButtonElement>(null);
  const discarding = preparation.status === "discarding";
  async function run(discard: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    let published: DrillAssignment | null = null;
    try {
      if (discard) {
        setProgress("Discarding the preparation…");
        await repository.discardPreparation(preparation.assignmentId);
      } else {
        setProgress("Resuming the assignment…");
        published = await publishDrillAssignment(
          repository,
          uid,
          preparation.assignmentId,
          (ready, total) =>
            setProgress(`${ready} of ${total} players prepared…`),
        );
      }
    } catch (failure) {
      setError(assignmentWriteError(failure));
    } finally {
      const scope = ["drill-assignments", demoTeamId, uid];
      await client.invalidateQueries({
        queryKey: [...scope, "preparation"],
      });
      if (published)
        await client.invalidateQueries({
          queryKey: [...scope, "list"],
          refetchType: "none",
        });
      setProgress("");
      setBusy(false);
    }
    if (published)
      navigate(assignmentPath(published.id), { state: { published: true } });
  }
  return (
    <section
      className="assignment-preparation"
      aria-labelledby="assignment-preparation-title"
    >
      <p className="assignment-meta">Unpublished assignment</p>
      <h2 id="assignment-preparation-title">{preparation.terms.title}</h2>
      <p>
        {discarding
          ? "The discard was interrupted."
          : `${preparation.cursor} of ${preparation.playerIds.length} players prepared.`}
      </p>
      {error && (
        <p className="identity-error" role="alert">
          {error}
        </p>
      )}
      {progress && <p role="status">{progress}</p>}
      {confirming && !discarding ? (
        <div className="drill-archive-confirmation">
          <h3 tabIndex={-1} ref={discardHeading}>
            Discard this preparation?
          </h3>
          <div className="drill-actions">
            <button
              className="button button-primary"
              disabled={busy}
              onClick={() => void run(true)}
            >
              Confirm discard
            </button>
            <button
              className="button button-secondary"
              disabled={busy}
              onClick={() => {
                setConfirming(false);
                requestAnimationFrame(() => discardButton.current?.focus());
              }}
            >
              Keep preparation
            </button>
          </div>
        </div>
      ) : (
        <div className="drill-actions">
          {discarding ? (
            <button
              className="button button-primary"
              disabled={busy}
              onClick={() => void run(true)}
            >
              Finish discard
            </button>
          ) : (
            <>
              <button
                className="button button-primary"
                disabled={busy}
                onClick={() => void run(false)}
              >
                Resume assignment
              </button>
              <button
                className="text-link"
                ref={discardButton}
                disabled={busy}
                onClick={() => {
                  setConfirming(true);
                  requestAnimationFrame(() => discardHeading.current?.focus());
                }}
              >
                Discard preparation
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}

type Decision =
  { status: "closed" | "cancelled" } | { playerId: string; playerName: string };

function AssignmentDetail({
  uid,
  repository,
  identity,
  results,
  id,
}: CoachAssignmentServices & { id: string; results: DrillResults }) {
  const scope = ["drill-assignments", demoTeamId, uid];
  const client = useQueryClient();
  const { state }: { state: unknown } = useLocation();
  const [message, setMessage] = useState(
    state &&
      typeof state === "object" &&
      "published" in state &&
      state.published === true
      ? "Assignment published."
      : "",
  );
  const [selection, setSelection] = useState<Decision | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const confirmation = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const access = useQuery({
    queryKey: [...scope, "team"],
    queryFn: () => identity.getTeamContext(),
  });
  const detail = useQuery({
    queryKey: [...scope, "detail", id],
    queryFn: () => repository.getAssignment(id),
    refetchOnMount: "always",
  });
  const assignment = detail.data;
  const loadedId = assignment?.id;
  const canManage =
    detail.isSuccess &&
    assignment?.status === "active" &&
    access.isSuccess &&
    assignment.seasonId === access.data.team.activeSeasonId;
  useEffect(() => {
    if (loadedId) heading.current?.focus();
  }, [loadedId]);

  function review(decision: Decision, from: HTMLElement) {
    setSelection(decision);
    setMessage("");
    setError("");
    returnFocus.current = from;
    requestAnimationFrame(() => confirmation.current?.focus());
  }
  async function confirm() {
    if (!selection || busy || !canManage) return;
    setBusy(true);
    setError("");
    try {
      if ("playerId" in selection) {
        await repository.cancelMember(id, selection.playerId);
        setMessage(`Assignment cancelled for ${selection.playerName}.`);
        await client.invalidateQueries({ queryKey: [...scope, "roster", id] });
      } else {
        await repository.setAssignmentStatus(id, selection.status);
        setMessage(
          selection.status === "closed"
            ? "Assignment closed."
            : "Assignment cancelled.",
        );
        await client.invalidateQueries({
          queryKey: [...scope, "list"],
          refetchType: "none",
        });
        await client.invalidateQueries({ queryKey: [...scope, "detail", id] });
      }
      setSelection(null);
      heading.current?.focus();
    } catch (failure) {
      setError(assignmentWriteError(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Link className="back-link" to={assignmentsPath}>
        <ArrowLeft size={16} aria-hidden="true" /> Assignments
      </Link>
      {detail.isPending && <p role="status">Loading assignment…</p>}
      {detail.isError && (
        <div className="drill-query-note">
          <p role="alert">The assignment couldn’t be loaded.</p>
          <button className="text-link" onClick={() => void detail.refetch()}>
            Try again
          </button>
        </div>
      )}
      {detail.isSuccess && !assignment && <h1>Assignment unavailable</h1>}
      {assignment && (
        <>
          <header className="page-heading assignment-heading">
            <div>
              <div className="assignment-title-context">
                <p className="page-context">
                  Drill assignment · Version {assignment.protocol.versionNumber}
                </p>
                <span
                  className="assignment-status"
                  data-status={assignment.status}
                >
                  {assignmentStatusLabels[assignment.status]}
                </span>
              </div>
              <h1 ref={heading} tabIndex={-1}>
                {assignment.title}
              </h1>
            </div>
          </header>
          {message && (
            <p className="assignment-result" role="status">
              {message}
            </p>
          )}
          {access.isError && (
            <div className="drill-query-note">
              <p role="alert">The active season couldn’t be checked.</p>
              <button
                className="text-link"
                onClick={() => void access.refetch()}
              >
                Try again
              </button>
            </div>
          )}
          <dl className="assignment-facts">
            <div>
              <dt>Required sessions</dt>
              <dd>{assignment.requiredSessions}</dd>
            </div>
            <div>
              <dt>Target per session</dt>
              <dd>{formatDrillTarget(assignment, assignment.protocol)}</dd>
            </div>
            <div>
              <dt>Starts</dt>
              <dd>
                <time dateTime={assignment.startsOn}>
                  {assignmentDate(assignment.startsOn)}
                </time>
              </dd>
            </div>
            <div>
              <dt>Due</dt>
              <dd>
                {assignment.dueOn ? (
                  <time dateTime={assignment.dueOn}>
                    {assignmentDate(assignment.dueOn)}
                  </time>
                ) : (
                  "No due date"
                )}
              </dd>
            </div>
          </dl>
          <CoachAssignmentProgress
            assignment={assignment}
            uid={uid}
            identity={identity}
            repository={repository}
            results={results}
            through={
              access.isSuccess
                ? localGolfDate(new Date(), access.data.team.timezone)
                : null
            }
            canManage={Boolean(canManage && !selection)}
            reviewCancellation={(playerId, playerName, from) =>
              review({ playerId, playerName }, from)
            }
          />
          {selection ? (
            <section
              className="assignment-review drill-archive-confirmation"
              aria-labelledby="assignment-confirmation"
            >
              <h2 id="assignment-confirmation" tabIndex={-1} ref={confirmation}>
                {"playerId" in selection
                  ? `Cancel for ${selection.playerName}?`
                  : selection.status === "closed"
                    ? "Close this assignment?"
                    : "Cancel this assignment?"}
              </h2>
              <p>Players keep their assignment history.</p>
              {error && (
                <p className="identity-error" role="alert">
                  {error}
                </p>
              )}
              <div className="drill-actions">
                <button
                  className="button button-primary"
                  disabled={busy || !canManage}
                  onClick={() => void confirm()}
                >
                  {"playerId" in selection || selection.status === "cancelled"
                    ? "Confirm cancellation"
                    : "Confirm close"}
                </button>
                <button
                  className="button button-secondary"
                  disabled={busy}
                  onClick={() => {
                    setSelection(null);
                    requestAnimationFrame(() => {
                      const id = returnFocus.current?.id;
                      if (id) document.getElementById(id)?.focus();
                    });
                  }}
                >
                  Keep assignment
                </button>
              </div>
            </section>
          ) : (
            canManage && (
              <div className="drill-actions assignment-detail-actions">
                <button
                  className="button button-secondary"
                  id="close-assignment"
                  onClick={(event) =>
                    review({ status: "closed" }, event.currentTarget)
                  }
                >
                  Close assignment
                </button>
                <button
                  className="text-link"
                  id="cancel-assignment"
                  onClick={(event) =>
                    review({ status: "cancelled" }, event.currentTarget)
                  }
                >
                  Cancel assignment
                </button>
              </div>
            )
          )}
          <details className="assignment-protocol">
            <summary>
              Assigned protocol
              <ChevronDown size={17} aria-hidden="true" />
            </summary>
            <DrillInstructions protocol={assignment.protocol} />
          </details>
        </>
      )}
    </>
  );
}
