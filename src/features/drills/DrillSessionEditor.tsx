import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { DrillResults } from "../../application/golf/drillResults";
import {
  drillResultInputSchema,
  measureDrillResult,
} from "../../domain/golf/drillResult";
import type {
  DrillResult,
  DrillResultSource,
} from "../../domain/golf/drillResult";
import { assignmentDate, assignmentWriteError } from "./assignmentPresentation";

export function DrillSessionEditor({
  uid,
  results,
  saved,
  cancel,
  ...form
}: {
  uid: string;
  results: DrillResults;
  source: DrillResultSource;
  dueOn: string | null;
  measurementType: DrillResult["measurementType"];
  attempts: number | null;
  from: string;
  through: string;
  previous: DrillResult | null;
  saved: (result: DrillResult) => Promise<void>;
  cancel: () => void;
}) {
  // Keep the reviewed version and revision while the player has an open form.
  const [
    { source, measurementType, attempts, from, through, previous, dueOn },
  ] = useState(form);
  const contextId = useId();
  const [playedOn, setPlayedOn] = useState(previous?.performedOn ?? through);
  const late = dueOn !== null && playedOn > dueOn;
  const [id] = useState(() => previous?.id ?? crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sameDay, setSameDay] = useState<string | null>(null);
  const score = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const countMakes = measurementType === "successCount";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    const rawScore = String(values.get("score") ?? "");
    const input = drillResultInputSchema.safeParse({
      score: rawScore.trim() ? Number(rawScore) : Number.NaN,
      performedOn: values.get("performedOn"),
      notes: String(values.get("notes") ?? "").trim() || null,
    });
    if (
      !input.success ||
      !measureDrillResult(measurementType, attempts, input.data.score).success
    ) {
      setError(
        countMakes
          ? `Enter the successes from 0 to ${attempts}.`
          : "Enter the total as a positive whole number.",
      );
      score.current?.focus();
      return;
    }
    setError("");
    setBusy(true);
    try {
      if (
        sameDay !== input.data.performedOn &&
        previous?.performedOn !== input.data.performedOn &&
        (await results.hasSameDaySession(
          uid,
          source,
          input.data.performedOn,
          id,
        ))
      ) {
        setSameDay(input.data.performedOn);
        requestAnimationFrame(() => saveButton.current?.focus());
        return;
      }
      const result = await results.saveResult(
        uid,
        id,
        source,
        input.data,
        previous?.revision ?? null,
      );
      await saved(result);
    } catch (failure) {
      setError(assignmentWriteError(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="player-session-editor"
      onSubmit={(event) => void submit(event)}
      onInput={() => {
        if (error) setError("");
        if (sameDay) setSameDay(null);
      }}
    >
      <h2 tabIndex={-1} ref={heading} aria-describedby={contextId}>
        {previous ? "Edit session" : "Log session"}
      </h2>
      <p
        id={contextId}
        className={late ? "session-credit drill-late" : "session-credit"}
        aria-live="polite"
      >
        {source.assignmentId === null
          ? "Voluntary practice. This session won’t count toward an assignment."
          : dueOn === null
            ? "Coach assignment · No due date"
            : late
              ? `After the ${assignmentDate(dueOn)} due date. This session will count as late.`
              : `Coach assignment · Due ${assignmentDate(dueOn)}`}
      </p>
      <fieldset disabled={busy}>
        <div className="player-session-fields">
          <label>
            {countMakes ? `Successes out of ${attempts}` : "Total strokes"}
            <input
              ref={score}
              name="score"
              type="number"
              inputMode="numeric"
              required
              min={countMakes ? 0 : 1}
              max={attempts ?? undefined}
              step={1}
              defaultValue={previous?.successes ?? previous?.strokes ?? ""}
            />
          </label>
          <label>
            Date played
            <input
              name="performedOn"
              type="date"
              required
              min={from}
              max={through}
              aria-describedby={contextId}
              defaultValue={previous?.performedOn ?? through}
              onChange={(event) => setPlayedOn(event.currentTarget.value)}
            />
          </label>
        </div>
        <details
          className="session-notes"
          open={previous?.notes != null ? true : undefined}
        >
          <summary>
            Notes (optional)
            <ChevronDown size={16} aria-hidden="true" />
          </summary>
          <label>
            <span className="sr-only">Session notes</span>
            <textarea
              name="notes"
              maxLength={500}
              rows={3}
              defaultValue={previous?.notes ?? ""}
            />
          </label>
        </details>
        {error && (
          <p className="identity-error" role="alert">
            {error}
          </p>
        )}
        {sameDay && (
          <p className="drill-session-warning" role="alert">
            You already logged this drill version on that date. Save another
            session if you practiced a second time.
          </p>
        )}
        <div className="drill-actions">
          <button
            className="button button-primary"
            ref={saveButton}
            type="submit"
          >
            {busy
              ? "Saving…"
              : sameDay
                ? "Save another session"
                : "Save session"}
          </button>
          <button
            className="button button-secondary"
            type="button"
            onClick={cancel}
          >
            Cancel
          </button>
        </div>
      </fieldset>
    </form>
  );
}
