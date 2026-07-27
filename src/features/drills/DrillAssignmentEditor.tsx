import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { publishDrillAssignment } from "../../application/golf/assignments";
import type { DrillAssignments } from "../../application/golf/assignments";
import type { DrillLibrary } from "../../application/golf/drills";
import {
  demoTeamId,
  type IdentityRepository,
} from "../../application/identity/repository";
import type { DrillVersion } from "../../domain/golf/drill";
import {
  assignmentTermsSchema,
  matchesAssignmentProtocol,
  maxAssignmentRecipients,
} from "../../domain/golf/drillAssignment";
import { localGolfDate } from "../../domain/golf/values";
import type { RosterEntry, Season } from "../../domain/identity/schemas";
import {
  assignmentPath,
  assignmentsPath,
  drillLibraryPath,
  getAssignmentPlayerId,
} from "./assignmentPaths";
import {
  assignmentWriteError,
  readAssignmentRoster,
} from "./assignmentPresentation";
import { drillCategoryLabels } from "./drillPresentation";

export type CoachAssignmentServices = {
  uid: string;
  repository: DrillAssignments;
  identity: IdentityRepository;
};

type SelectedDrill = { id: string; versionId: string; version: DrillVersion };
const groupNames = { varsity: "Varsity", jv: "JV", unassigned: "Unassigned" };

export function DrillAssignmentEditor({
  id,
  library,
  ...services
}: CoachAssignmentServices & {
  id: string;
  library: DrillLibrary;
}) {
  const { identity, repository, uid } = services;
  const assignmentPlayerId = getAssignmentPlayerId(useLocation().state);
  const scope = ["drill-assignments", demoTeamId, uid];
  const client = useQueryClient();
  const details = useQuery({
    queryKey: [...scope, "editor", id, assignmentPlayerId],
    queryFn: async () => {
      const [context, roster, drill, pending] = await Promise.all([
        client.fetchQuery({
          queryKey: [...scope, "team"],
          queryFn: () => identity.getTeamContext(),
        }),
        readAssignmentRoster(identity),
        library.getDrill(id),
        repository.getPreparation(),
      ]);
      const version = drill?.active
        ? await library.getVersion(drill.currentVersionId)
        : null;
      const target: SelectedDrill | null =
        version?.drillId === id &&
        drill?.title === version.title &&
        drill.category === version.category
          ? { id, versionId: drill.currentVersionId, version }
          : null;
      return {
        ...context,
        roster: roster.filter((entry) => entry.active),
        target,
        pending,
      };
    },
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
  });
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const ready = details.data;
  const waiting =
    details.isPending ||
    (assignmentPlayerId !== null &&
      details.isSuccess &&
      !details.isFetchedAfterMount);
  const initialPlayer = ready?.roster.find(
    (entry) => entry.uid === assignmentPlayerId,
  );
  return (
    <>
      <Link
        className="back-link"
        to={drillLibraryPath}
        state={assignmentPlayerId ? { assignmentPlayerId } : undefined}
      >
        <ArrowLeft size={16} aria-hidden="true" /> Drill library
      </Link>
      <header className="page-heading assignment-heading">
        <h1 ref={heading} tabIndex={-1}>
          Assign drill
        </h1>
      </header>
      {waiting && (
        <p role="status">
          {details.fetchStatus === "paused"
            ? "Reconnect to load the drill and roster."
            : "Loading the drill and roster…"}
        </p>
      )}
      {details.isError && (
        <div className="drill-query-note">
          <p role="alert">The drill and roster couldn’t be loaded.</p>
          <button className="text-link" onClick={() => void details.refetch()}>
            Try again
          </button>
        </div>
      )}
      {!waiting &&
        details.isSuccess &&
        ready &&
        (ready.pending ? (
          <section className="assignment-empty">
            <h2>An assignment is being prepared</h2>
            <p>
              Open Assignments to finish or discard the existing preparation.
            </p>
            <Link className="button button-secondary" to={assignmentsPath}>
              Open assignments
            </Link>
          </section>
        ) : !ready.target || !ready.season || !ready.team.activeSeasonId ? (
          <p className="muted">
            Choose an active drill and season before assigning practice.
          </p>
        ) : ready.roster.length === 0 ? (
          <section className="assignment-empty">
            <h2>There are no active players</h2>
            <Link className="button button-secondary" to="/coach/members">
              Open team access
            </Link>
          </section>
        ) : (
          <>
            {assignmentPlayerId && !initialPlayer && (
              <p role="status">
                That player is no longer on the active roster.
              </p>
            )}
            <AssignmentForm
              {...services}
              key={`${ready.target.versionId}:${assignmentPlayerId ?? ""}`}
              drill={ready.target}
              roster={ready.roster}
              season={ready.season}
              seasonId={ready.team.activeSeasonId}
              timeZone={ready.team.timezone}
              initialPlayerId={initialPlayer?.uid ?? null}
            />
          </>
        ))}
    </>
  );
}

function AssignmentForm({
  repository,
  uid,
  drill,
  roster,
  season,
  seasonId,
  timeZone,
  initialPlayerId,
}: CoachAssignmentServices & {
  drill: SelectedDrill;
  roster: RosterEntry[];
  season: Season;
  seasonId: string;
  timeZone: string;
  initialPlayerId: string | null;
}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [id] = useState(() => crypto.randomUUID());
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    () => new Set(initialPlayerId ? [initialPlayerId] : []),
  );
  const [error, setError] = useState("");
  const [invalidDue, setInvalidDue] = useState(false);
  const [progress, setProgress] = useState("");
  const [busy, setBusy] = useState(false);
  const [begun, setBegun] = useState(false);
  const checked = roster.filter((entry) => selected.has(entry.uid));
  const fixedAttempts = drill.version.measurementType === "successCount";
  const today = localGolfDate(new Date(), timeZone);
  const startsOn =
    today < season.startsOn
      ? season.startsOn
      : today > season.endsOn
        ? season.endsOn
        : today;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setInvalidDue(false);
    if (checked.length === 0 || checked.length > maxAssignmentRecipients) {
      setError("Choose between 1 and 60 active players.");
      const first =
        event.currentTarget.querySelector<HTMLInputElement>("[type=checkbox]");
      first?.focus();
      return;
    }
    const data = new FormData(event.currentTarget);
    const target = data.get("target");
    const targetValue =
      typeof target === "string" && target.trim() ? Number(target) : null;
    const parsed = assignmentTermsSchema.safeParse({
      title: drill.version.title,
      drillId: drill.id,
      versionId: drill.versionId,
      seasonId,
      requiredSessions: Number(data.get("requiredSessions")),
      startsOn: data.get("startsOn"),
      dueOn: data.get("dueOn") || null,
      targetSuccesses: fixedAttempts ? targetValue : null,
      targetStrokes: fixedAttempts ? null : targetValue,
    });
    if (!parsed.success) {
      const dueIsInvalid = parsed.error.issues[0]?.path[0] === "dueOn";
      setError(
        dueIsInvalid
          ? "Choose a due date on or after the start date."
          : "Check the dates, session count and target.",
      );
      if (dueIsInvalid) {
        setInvalidDue(true);
        const field = event.currentTarget.elements.namedItem("dueOn");
        if (field instanceof HTMLInputElement)
          requestAnimationFrame(() => field.focus());
      }
      return;
    }
    if (!matchesAssignmentProtocol(parsed.data, drill.version)) {
      setError("Choose a target within the drill’s scoring range.");
      return;
    }
    setBusy(true);
    setProgress("Preparing the assignment…");
    try {
      await repository.beginPreparation({
        uid,
        id,
        terms: parsed.data,
        playerIds: checked.map((entry) => entry.uid),
      });
      setBegun(true);
      const saved = await publishDrillAssignment(
        repository,
        uid,
        id,
        (ready, total) => {
          setProgress(`${ready} of ${total} players prepared…`);
        },
      );
      const scope = ["drill-assignments", demoTeamId, uid];
      await Promise.all([
        client.invalidateQueries({
          queryKey: [...scope, "preparation"],
          refetchType: "none",
        }),
        client.invalidateQueries({
          queryKey: [...scope, "list"],
          refetchType: "none",
        }),
      ]);
      navigate(assignmentPath(saved.id), {
        replace: true,
        state: { published: true },
      });
    } catch (failure) {
      setError(assignmentWriteError(failure));
    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  return (
    <form
      className="assignment-editor"
      onInput={() => {
        if (error && !busy) setError("");
        if (invalidDue) setInvalidDue(false);
      }}
      onSubmit={(event) => void submit(event)}
    >
      <div className="assignment-editor-grid">
        <fieldset className="assignment-panel" disabled={busy || begun}>
          <p className="assignment-meta">
            {drillCategoryLabels[drill.version.category]} · Version{" "}
            {drill.version.versionNumber}
          </p>
          <h2>{drill.version.title}</h2>
          <div className="assignment-fields">
            <label>
              Required sessions
              <input
                name="requiredSessions"
                type="number"
                min={1}
                max={50}
                required
                defaultValue={1}
              />
            </label>
            <label>
              {fixedAttempts ? "Target successes" : "Maximum strokes"}
              <input
                name="target"
                type="number"
                inputMode="numeric"
                min={fixedAttempts ? 0 : 1}
                max={drill.version.attemptsRequired ?? undefined}
                defaultValue={
                  drill.version.targetSuccesses ??
                  drill.version.targetStrokes ??
                  ""
                }
                aria-describedby="assignment-target-context"
              />
              <small id="assignment-target-context">
                {fixedAttempts
                  ? `Optional · out of ${drill.version.attemptsRequired} attempts`
                  : "Optional · strokes per session"}
              </small>
            </label>
            <label>
              Start date
              <input
                name="startsOn"
                type="date"
                required
                min={season.startsOn}
                max={season.endsOn}
                defaultValue={startsOn}
              />
            </label>
            <div>
              <label>
                Due date (optional)
                <input
                  name="dueOn"
                  type="date"
                  min={season.startsOn}
                  max={season.endsOn}
                  aria-invalid={invalidDue || undefined}
                  aria-describedby={
                    invalidDue ? "assignment-due-error" : undefined
                  }
                />
              </label>
              {invalidDue && (
                <p
                  className="identity-error assignment-field-error"
                  role="alert"
                  id="assignment-due-error"
                >
                  {error}
                </p>
              )}
            </div>
          </div>
        </fieldset>
        <fieldset
          className="assignment-panel"
          disabled={busy || begun}
          aria-labelledby="assignment-recipients"
        >
          <div className="assignment-recipients-heading">
            <div>
              <h2 id="assignment-recipients">Players</h2>
              <p className="assignment-meta" aria-live="polite">
                {checked.length} selected
              </p>
            </div>
            <button
              className="text-link"
              type="button"
              disabled={roster.length > maxAssignmentRecipients}
              onClick={() =>
                setSelected(
                  checked.length === roster.length
                    ? new Set()
                    : new Set(roster.map((entry) => entry.uid)),
                )
              }
            >
              {checked.length === roster.length
                ? "Clear selection"
                : "Select all"}
            </button>
          </div>
          <ul className="assignment-picker">
            {roster.map((entry) => (
              <li key={entry.uid}>
                <label>
                  <input
                    type="checkbox"
                    checked={selected.has(entry.uid)}
                    onChange={(event) => {
                      const next = new Set(selected);
                      if (event.target.checked) next.add(entry.uid);
                      else next.delete(entry.uid);
                      setSelected(next);
                    }}
                  />
                  <span>{entry.displayName}</span>
                  <small>{groupNames[entry.group]}</small>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      </div>
      <div className="assignment-submit">
        {error && !invalidDue && (
          <p className="identity-error" role="alert">
            {error}
          </p>
        )}
        {progress && <p role="status">{progress}</p>}
        <div className="drill-actions">
          {begun && !busy ? (
            <Link className="button button-primary" to={assignmentsPath}>
              Open assignments
            </Link>
          ) : (
            <button
              type="submit"
              className="button button-primary"
              disabled={busy}
            >
              {busy ? "Publishing…" : "Publish assignment"}
            </button>
          )}
          {!busy && !begun && (
            <Link className="button button-secondary" to={drillLibraryPath}>
              Cancel
            </Link>
          )}
        </div>
      </div>
    </form>
  );
}
