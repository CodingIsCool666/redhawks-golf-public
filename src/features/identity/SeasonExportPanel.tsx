import { Download } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  SeasonExportError,
  type ExportAccount,
  type ExportSeason,
  type ExportSelection,
  type PreparedExport,
  type SeasonExportService,
} from "../../application/golf/seasonExport";

type SeasonOptions =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; seasons: ExportSeason[] };

type DownloadState =
  | { status: "idle" | "preparing" }
  | { status: "error"; message: string }
  | { status: "empty"; skippedCount: number }
  | { status: "ready"; file: Omit<PreparedExport, "content">; url: string };

export function SeasonExportPanel({
  uid,
  role,
  connected,
  service,
}: ExportAccount & { connected: boolean; service: SeasonExportService }) {
  return (
    <section
      className="panel device-settings-panel"
      aria-labelledby="export-heading"
    >
      <h2 id="export-heading">Export data</h2>
      {connected ? (
        <ExportForm key={uid} uid={uid} role={role} service={service} />
      ) : (
        <p role="status">Reconnect to the team to prepare a download.</p>
      )}
    </section>
  );
}

function ExportForm({
  uid,
  role,
  service,
}: ExportAccount & { service: SeasonExportService }) {
  const formId = useId();
  const [options, setOptions] = useState<SeasonOptions>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [selection, setSelection] = useState<ExportSelection>({
    seasonId: "",
    format: "csv",
    kind: "all",
    length: "all",
  });
  const [download, setDownload] = useState<DownloadState>({ status: "idle" });
  const request = useRef<AbortController | null>(null);
  const fileUrl = useRef<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void service.seasons({ uid, role }, controller.signal).then(
      (seasons) => {
        if (controller.signal.aborted) return;
        setOptions({ status: "ready", seasons });
        setSelection((previous) => ({
          ...previous,
          seasonId: seasons[0]?.id ?? "",
        }));
      },
      () => {
        if (!controller.signal.aborted) setOptions({ status: "error" });
      },
    );
    return () => controller.abort();
  }, [attempt, role, service, uid]);

  useEffect(
    () => () => {
      request.current?.abort();
      if (fileUrl.current) URL.revokeObjectURL(fileUrl.current);
    },
    [],
  );

  function clearDownload() {
    if (fileUrl.current) URL.revokeObjectURL(fileUrl.current);
    fileUrl.current = null;
    setDownload({ status: "idle" });
  }

  function changeSelection(change: Partial<ExportSelection>) {
    clearDownload();
    setSelection((previous) => ({ ...previous, ...change }));
  }

  async function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current || !selection.seasonId) return;
    clearDownload();
    const controller = new AbortController();
    request.current = controller;
    setDownload({ status: "preparing" });
    try {
      const { content, ...file } = await service.prepare(
        { uid, role },
        selection,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (file.recordCount === 0) {
        setDownload({ status: "empty", skippedCount: file.skippedCount });
        return;
      }
      const url = URL.createObjectURL(
        new Blob([content], { type: file.mimeType }),
      );
      fileUrl.current = url;
      setDownload({ status: "ready", file, url });
    } catch (error) {
      if (controller.signal.aborted) return;
      setDownload({
        status: "error",
        message:
          error instanceof SeasonExportError
            ? error.message
            : "The export couldn’t be prepared. Check your connection and try again.",
      });
    } finally {
      if (request.current === controller) request.current = null;
    }
  }

  if (options.status === "loading")
    return <p role="status">Loading seasons…</p>;
  if (options.status === "error") {
    return (
      <div className="settings-export-feedback">
        <p role="alert">Seasons couldn’t be loaded. Check your connection.</p>
        <button
          className="button button-secondary"
          type="button"
          onClick={() => {
            setOptions({ status: "loading" });
            setAttempt((value) => value + 1);
          }}
        >
          Try again
        </button>
      </div>
    );
  }
  if (options.seasons.length === 0)
    return <p role="status">There are no seasons to export yet.</p>;

  const preparing = download.status === "preparing";
  const csv = selection.format === "csv";
  return (
    <form className="settings-export" onSubmit={(event) => void prepare(event)}>
      {role === "coach" && (
        <p>Store team exports in a school-approved location.</p>
      )}
      <fieldset className="settings-export-fields" disabled={preparing}>
        <legend className="sr-only">Export options</legend>
        <div className="settings-export-field">
          <label htmlFor={`${formId}-season`}>Season</label>
          <select
            id={`${formId}-season`}
            value={selection.seasonId}
            onChange={(event) =>
              changeSelection({ seasonId: event.target.value })
            }
          >
            {options.seasons.map((season) => (
              <option key={season.id} value={season.id}>
                {season.name}
              </option>
            ))}
          </select>
        </div>
        <div className="settings-export-field">
          <label htmlFor={`${formId}-format`}>File format</label>
          <select
            id={`${formId}-format`}
            value={selection.format}
            onChange={(event) =>
              changeSelection({
                format: event.target.value === "json" ? "json" : "csv",
              })
            }
          >
            <option value="csv">Rounds spreadsheet (CSV)</option>
            <option value="json">
              {role === "coach"
                ? "Team season package (JSON)"
                : "My rounds and drills (JSON)"}
            </option>
          </select>
        </div>
        {csv && (
          <>
            <div className="settings-export-field">
              <label htmlFor={`${formId}-kind`}>Round type</label>
              <select
                id={`${formId}-kind`}
                value={selection.kind}
                onChange={(event) =>
                  changeSelection({
                    kind: event.target.value as ExportSelection["kind"],
                  })
                }
              >
                <option value="all">All round types</option>
                <option value="practice">Practice</option>
                <option value="tournament">Tournament</option>
                <option value="qualifier">Qualifier</option>
              </select>
            </div>
            <div className="settings-export-field">
              <label htmlFor={`${formId}-length`}>Holes played</label>
              <select
                id={`${formId}-length`}
                value={selection.length}
                onChange={(event) => {
                  const value = event.target.value;
                  changeSelection({
                    length: value === "9" ? 9 : value === "18" ? 18 : "all",
                  });
                }}
              >
                <option value="all">9 and 18 holes</option>
                <option value="9">9 holes</option>
                <option value="18">18 holes</option>
              </select>
            </div>
          </>
        )}
      </fieldset>
      {download.status === "error" && (
        <p className="identity-error" role="alert">
          {download.message}
        </p>
      )}
      {download.status === "empty" && (
        <p role="status">
          {download.skippedCount
            ? "Saved records in this season need review before they can be exported."
            : "No saved records match this export. Choose a different season or filter."}
        </p>
      )}
      {download.status === "preparing" && (
        <p role="status">Reading saved records…</p>
      )}
      {download.status === "ready" && (
        <p className="device-status" role="status">
          {download.file.recordCount}{" "}
          {download.file.recordCount === 1 ? "record is" : "records are"} ready
          to download.
          {download.file.skippedCount > 0 &&
            ` ${download.file.skippedCount} saved records need review and were skipped.`}
        </p>
      )}
      <div className="settings-export-actions">
        {download.status === "ready" && (
          <a
            className="button button-primary"
            href={download.url}
            download={download.file.fileName}
          >
            <Download size={17} aria-hidden="true" />
            Download {csv ? "CSV" : "JSON"}
          </a>
        )}
        <button
          className={`button ${download.status === "ready" ? "button-secondary" : "button-primary"}`}
          disabled={preparing}
          type="submit"
        >
          {download.status === "ready" ? "Prepare again" : "Prepare download"}
        </button>
        {preparing && (
          <button
            className="button button-secondary"
            type="button"
            onClick={() => {
              request.current?.abort();
              request.current = null;
              clearDownload();
            }}
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
