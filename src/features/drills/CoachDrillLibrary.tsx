import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import type { DrillCursor, DrillLibrary } from "../../application/golf/drills";
import { demoTeamId } from "../../application/identity/repository";
import type { DrillVersion } from "../../domain/golf/drill";
import { coachPlayerPath } from "../practice/coachPlayerPaths";
import { getAssignmentPlayerId } from "./assignmentPaths";
import { DrillDetail } from "./DrillDetail";
import { DrillEditor } from "./DrillEditor";
import { CoachPracticeNav } from "./CoachPracticeNav";
import { drillCategoryLabels } from "./drillPresentation";
import "./drillLibrary.css";
import "./practiceSkillTile.css";

type Editor = {
  id: string;
  versionId: string | null;
  previous: DrillVersion | null;
};

export function CoachDrillLibrary({
  uid,
  library,
}: {
  uid: string;
  library: DrillLibrary;
}) {
  const assignmentPlayerId = getAssignmentPlayerId(useLocation().state);
  const visibility = assignmentPlayerId ? "active" : "all";
  const scope = ["drill-library", demoTeamId, uid];
  const client = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [message, setMessage] = useState("");
  const title = useRef<HTMLHeadingElement>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const returnButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (assignmentPlayerId) title.current?.focus();
  }, [assignmentPlayerId]);
  const directory = useInfiniteQuery({
    queryKey: [...scope, "directory", visibility],
    queryFn: ({ pageParam }) => library.listDrills(visibility, pageParam),
    initialPageParam: null as DrillCursor<string> | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchOnMount: "always",
  });
  const rows = directory.data?.pages.flatMap((page) => page.records) ?? [];
  const listed = selected ? rows.find((row) => row.id === selected) : rows[0];
  const direct = useQuery({
    queryKey: [...scope, "drill", selected],
    enabled: Boolean(selected && !listed && !directory.isPending),
    queryFn: () => (selected ? library.getDrill(selected) : null),
  });
  // A new or renamed drill may sort beyond the loaded directory pages.
  const drill =
    listed ??
    (selected && direct.data ? { ...direct.data, id: selected } : null);

  function focusDetail() {
    requestAnimationFrame(() => {
      const back = returnButton.current;
      (
        detailHeading.current ?? (back?.offsetParent ? back : title.current)
      )?.focus();
    });
  }

  function openDrill(id: string) {
    setSelected(id);
    setMessage("");
    focusDetail();
  }

  if (editor) {
    return (
      <DrillEditor
        previous={editor.previous}
        cancel={() => {
          setEditor(null);
          if (editor.previous) focusDetail();
          else requestAnimationFrame(() => add.current?.focus());
        }}
        save={async (versionId, protocol) => {
          const saved = await library.saveVersion({
            uid,
            drillId: editor.id,
            versionId,
            expectedVersionId: editor.versionId,
            protocol,
          });
          await client.invalidateQueries({ queryKey: scope });
          setSelected(editor.id);
          setMessage(`Version ${saved.versionNumber} saved.`);
          setEditor(null);
          focusDetail();
        }}
      />
    );
  }

  return (
    <div className="drill-library" data-open={selected !== null}>
      {assignmentPlayerId && (
        <Link
          className="back-link"
          to={coachPlayerPath(assignmentPlayerId, true)}
        >
          <ArrowLeft size={17} aria-hidden="true" /> Player practice
        </Link>
      )}
      <header className="page-heading drill-page-heading">
        <h1 ref={title} tabIndex={-1}>
          {assignmentPlayerId ? "Choose a drill" : "Drill library"}
        </h1>
        <div className="drill-actions">
          <button
            className={
              assignmentPlayerId
                ? "button button-secondary"
                : "button button-primary"
            }
            ref={add}
            onClick={() => {
              setMessage("");
              setEditor({
                id: crypto.randomUUID(),
                versionId: null,
                previous: null,
              });
            }}
          >
            <Plus size={17} aria-hidden="true" /> New drill
          </button>
        </div>
      </header>
      <CoachPracticeNav />
      {message && (
        <p className="access-result drill-status" role="status">
          {message}
        </p>
      )}
      <div className="drill-workbench">
        <section className="drill-directory" aria-label="Drills">
          {directory.isPending && <p role="status">Loading drills…</p>}
          {directory.isError && (
            <div className="drill-query-note">
              <p role="alert">Drills couldn’t be loaded.</p>
              <button
                className="text-link"
                onClick={() => void directory.refetch()}
              >
                Try again
              </button>
            </div>
          )}
          {directory.data?.pages.some((page) => page.invalidCount > 0) && (
            <p className="drill-invalid-notice" role="alert">
              Some drill records need review.
            </p>
          )}
          {directory.isSuccess && rows.length === 0 && (
            <p className="drill-directory-empty">
              {assignmentPlayerId
                ? "No active drills are available."
                : "No drills have been added."}
            </p>
          )}
          {rows.length > 0 && (
            <ul className="drill-directory-list">
              {rows.map((row) => (
                <li key={row.id}>
                  <button
                    type="button"
                    className="drill-choice"
                    id={`drill-choice-${row.id}`}
                    aria-current={row.id === selected ? "true" : undefined}
                    data-previewed={row.id === drill?.id}
                    onClick={() => openDrill(row.id)}
                  >
                    <span
                      className="practice-skill-photo"
                      data-skill={row.category}
                      aria-hidden="true"
                    />
                    <span>
                      <strong>{row.title}</strong>
                      <small>
                        {drillCategoryLabels[row.category]}
                        {!row.active && " · Archived"}
                      </small>
                    </span>
                    <ChevronRight size={17} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {directory.hasNextPage && (
            <button
              className="text-link drill-more"
              disabled={directory.isFetchingNextPage}
              onClick={() => void directory.fetchNextPage()}
            >
              {directory.isFetchingNextPage
                ? "Loading more drills…"
                : "Load more drills"}
            </button>
          )}
        </section>
        <div className="drill-open">
          {selected && (
            <button
              className="text-link drill-return"
              ref={returnButton}
              onClick={() => {
                setSelected(null);
                setMessage("");
                requestAnimationFrame(() => {
                  (
                    document.getElementById(`drill-choice-${selected}`) ??
                    title.current
                  )?.focus();
                });
              }}
            >
              <ArrowLeft size={17} aria-hidden="true" /> All drills
            </button>
          )}
          {selected &&
            !drill &&
            (direct.isError || direct.isSuccess ? (
              <div className="drill-query-note">
                <p role="alert">The selected drill couldn’t be loaded.</p>
                <button
                  className="text-link"
                  onClick={() => void direct.refetch()}
                >
                  Try again
                </button>
              </div>
            ) : (
              <p role="status">Loading drill…</p>
            ))}
          {drill && (
            <DrillDetail
              key={drill.id}
              scope={scope}
              drill={drill}
              library={library}
              heading={detailHeading}
              assignmentPlayerId={assignmentPlayerId}
              revise={(previous) => {
                setMessage("");
                setEditor({
                  id: drill.id,
                  versionId: drill.currentVersionId,
                  previous,
                });
              }}
              archived={async () => {
                setMessage("Drill archived.");
                await client.invalidateQueries({ queryKey: scope });
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
