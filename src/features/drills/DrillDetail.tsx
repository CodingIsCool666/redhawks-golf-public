import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useRef, useState } from "react";
import type { RefObject } from "react";
import { Link } from "react-router-dom";
import type {
  DrillCursor,
  DrillEntry,
  DrillLibrary,
} from "../../application/golf/drills";
import type { DrillVersion } from "../../domain/golf/drill";
import { assignDrillPath } from "./assignmentPaths";
import { DrillInstructions } from "./DrillInstructions";
import { drillCategoryLabels, drillWriteError } from "./drillPresentation";

const versionDate = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "America/Chicago",
});

function Protocol({ version }: { version: DrillVersion }) {
  const countSuccesses = version.measurementType === "successCount";
  const target = countSuccesses
    ? version.targetSuccesses
    : version.targetStrokes;
  return (
    <>
      <dl className="drill-measures">
        <div>
          <dt>{countSuccesses ? "Attempts" : "Scoring"}</dt>
          <dd>{countSuccesses ? version.attemptsRequired : "Strokes"}</dd>
        </div>
        <div>
          <dt>Target</dt>
          <dd>
            {target === null
              ? "No target"
              : countSuccesses
                ? `${target} of ${version.attemptsRequired}`
                : `${target} or fewer`}
          </dd>
        </div>
        {version.estimatedMinutes !== null && (
          <div>
            <dt>Est. time</dt>
            <dd>{version.estimatedMinutes} min</dd>
          </div>
        )}
      </dl>
      <DrillInstructions protocol={version} />
    </>
  );
}

function VersionHistory({
  scope,
  drill,
  library,
}: {
  scope: readonly string[];
  drill: DrillEntry;
  library: DrillLibrary;
}) {
  const query = useInfiniteQuery({
    queryKey: [...scope, "history", drill.id],
    queryFn: ({ pageParam }) => library.listVersions(drill.id, pageParam),
    initialPageParam: null as DrillCursor<number> | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchOnMount: "always",
  });
  const records = query.data?.pages.flatMap((page) => page.records) ?? [];
  return (
    <div className="drill-history-body">
      {query.isPending && <p role="status">Loading version history…</p>}
      {query.isError && (
        <div className="drill-query-note">
          <p role="alert">Version history couldn’t be loaded.</p>
          <button className="text-link" onClick={() => void query.refetch()}>
            Try again
          </button>
        </div>
      )}
      {query.data?.pages.some((page) => page.invalidCount > 0) && (
        <p role="alert">Some versions need review.</p>
      )}
      {query.isSuccess && records.length === 0 && (
        <p className="muted">No versions could be displayed.</p>
      )}
      {records.length > 0 && (
        <ul className="drill-history-list">
          {records.map((version) => {
            const date = (
              <time dateTime={new Date(version.createdAt).toISOString()}>
                {versionDate.format(version.createdAt)}
              </time>
            );
            const label = <span>Version {version.versionNumber}</span>;
            return (
              <li key={version.id}>
                {version.id === drill.currentVersionId ? (
                  <div className="drill-history-current">
                    {label}
                    <small>{date} · Current</small>
                  </div>
                ) : (
                  <details
                    className="drill-history-version"
                    name={`drill-history-${drill.id}`}
                  >
                    <summary>
                      {label}
                      <small>{date}</small>
                      <ChevronDown size={16} aria-hidden="true" />
                    </summary>
                    <div className="drill-history-protocol">
                      {version.title !== drill.title && (
                        <p className="drill-former-name">{version.title}</p>
                      )}
                      {version.category !== drill.category && (
                        <p className="muted">
                          {drillCategoryLabels[version.category]}
                        </p>
                      )}
                      <Protocol version={version} />
                    </div>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {query.hasNextPage && (
        <button
          className="text-link"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {query.isFetchingNextPage
            ? "Loading more versions…"
            : "Load more versions"}
        </button>
      )}
    </div>
  );
}

export function DrillDetail({
  scope,
  drill,
  library,
  heading,
  assignmentPlayerId,
  revise,
  archived,
}: {
  scope: readonly string[];
  drill: DrillEntry;
  library: DrillLibrary;
  heading: RefObject<HTMLHeadingElement | null>;
  assignmentPlayerId: string | null;
  revise: (version: DrillVersion) => void;
  archived: () => Promise<void>;
}) {
  const query = useQuery({
    queryKey: [...scope, "version", drill.currentVersionId],
    queryFn: () => library.getVersion(drill.currentVersionId),
  });
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirmingVersionId, setConfirmingVersionId] = useState<string | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const archiveHeading = useRef<HTMLHeadingElement>(null);
  const archiveButton = useRef<HTMLButtonElement>(null);
  const version = query.data;
  const versionMatches =
    version?.drillId === drill.id &&
    version.title === drill.title &&
    version.category === drill.category;
  const confirming = confirmingVersionId !== null;

  async function archive() {
    if (busy || !confirmingVersionId) return;
    setBusy(true);
    setError("");
    try {
      await library.archiveDrill(drill.id, confirmingVersionId);
      setConfirmingVersionId(null);
      await archived();
      if (heading.current?.dataset.drillId === drill.id)
        heading.current.focus();
    } catch (failure) {
      setError(drillWriteError(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="drill-detail" aria-labelledby="drill-detail-title">
      <div className="drill-detail-main">
        <div className="drill-detail-heading">
          <p>
            {drillCategoryLabels[drill.category]}
            {versionMatches && ` · Version ${version.versionNumber}`}
          </p>
          {!drill.active && <span className="drill-archived">Archived</span>}
          <h2
            id="drill-detail-title"
            tabIndex={-1}
            ref={heading}
            data-drill-id={drill.id}
          >
            {drill.title}
          </h2>
        </div>
        {query.isPending && <p role="status">Loading drill protocol…</p>}
        {(query.isError || (query.isSuccess && !versionMatches)) && (
          <div className="drill-query-note">
            <p role="alert">
              {query.isError
                ? "The drill protocol couldn’t be loaded."
                : "The current version needs review."}
            </p>
            <button className="text-link" onClick={() => void query.refetch()}>
              Try again
            </button>
          </div>
        )}
        {!query.isError && versionMatches && (
          <>
            <Protocol version={version} />
            {drill.active && !confirming && (
              <div className="drill-actions drill-detail-actions">
                <Link
                  className="button button-primary"
                  to={assignDrillPath(drill.id)}
                  state={
                    assignmentPlayerId ? { assignmentPlayerId } : undefined
                  }
                >
                  Assign drill
                </Link>
                <button
                  className="button button-secondary"
                  onClick={() => revise(version)}
                >
                  New version
                </button>
                <button
                  className="text-link"
                  ref={archiveButton}
                  onClick={() => {
                    setConfirmingVersionId(drill.currentVersionId);
                    requestAnimationFrame(() =>
                      archiveHeading.current?.focus(),
                    );
                  }}
                >
                  Archive drill
                </button>
              </div>
            )}
            {confirming && (
              <section
                className="drill-archive-confirmation"
                aria-labelledby="drill-archive-title"
              >
                <h3 id="drill-archive-title" ref={archiveHeading} tabIndex={-1}>
                  Archive this drill?
                </h3>
                <p>
                  The drill leaves the active library. Its version history stays
                  available.
                </p>
                {error && (
                  <p className="identity-error" role="alert">
                    {error}
                  </p>
                )}
                <div className="drill-actions">
                  <button
                    className="button button-primary"
                    disabled={busy}
                    onClick={() => void archive()}
                  >
                    {busy ? "Archiving…" : "Confirm archive"}
                  </button>
                  <button
                    className="button button-secondary"
                    disabled={busy}
                    onClick={() => {
                      setConfirmingVersionId(null);
                      setError("");
                      requestAnimationFrame(() =>
                        archiveButton.current?.focus(),
                      );
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </section>
            )}
          </>
        )}
      </div>
      <details
        className="drill-history"
        onToggle={(event) => setHistoryOpen(event.currentTarget.open)}
      >
        <summary>
          Version history
          <ChevronDown size={17} aria-hidden="true" />
        </summary>
        {historyOpen && (
          <VersionHistory scope={scope} drill={drill} library={library} />
        )}
      </details>
    </section>
  );
}
