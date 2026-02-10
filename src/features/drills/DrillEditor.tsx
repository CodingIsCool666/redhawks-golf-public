import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { drillProtocolSchema } from "../../domain/golf/drill";
import type { DrillProtocol, DrillVersion } from "../../domain/golf/drill";
import { sameGolfPayload } from "../../domain/golf/values";
import { drillCategoryLabels, drillWriteError } from "./drillPresentation";

type Problem = { name: string; message: string };

const inputMessages: Record<string, string> = {
  title: "Enter a drill name of up to 120 characters.",
  category: "Choose a category.",
  setup: "Describe the setup in up to 1,000 characters.",
  instructions:
    "Enter the instructions and scoring criteria in up to 1,000 characters.",
  attemptsRequired: "Enter the number of attempts as a positive whole number.",
  targetSuccesses:
    "Enter a whole number of successes or leave the target blank.",
  targetStrokes:
    "Enter a positive whole number of strokes or leave the target blank.",
  estimatedMinutes:
    "Enter a positive whole number of minutes or leave the time blank.",
};

function EditorField({
  name,
  label,
  hint,
  problem,
  children,
}: {
  name: string;
  label: string;
  hint?: string;
  problem: Problem | null;
  children: (attributes: {
    id: string;
    name: string;
    "aria-invalid": true | undefined;
    "aria-describedby": string | undefined;
  }) => ReactNode;
}) {
  const id = `drill-field-${name}`;
  const message = problem?.name === name ? problem.message : null;
  const describedBy = [
    ...(hint ? [`${id}-hint`] : []),
    ...(message ? [`${id}-error`] : []),
  ];
  return (
    <div className="drill-field">
      <label htmlFor={id}>{label}</label>
      {hint && <p id={`${id}-hint`}>{hint}</p>}
      {children({
        id,
        name,
        "aria-invalid": message ? true : undefined,
        "aria-describedby": describedBy.join(" ") || undefined,
      })}
      {message && (
        <p className="identity-error" role="alert" id={`${id}-error`}>
          {message}
        </p>
      )}
    </div>
  );
}

export function DrillEditor({
  previous,
  save,
  cancel,
}: {
  previous: DrillVersion | null;
  save: (versionId: string, protocol: DrillProtocol) => Promise<void>;
  cancel: () => void;
}) {
  const [measurement, setMeasurement] = useState(
    previous?.measurementType ?? "successCount",
  );
  const [problem, setProblem] = useState<Problem | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const attempt = useRef<{ id: string; protocol: DrillProtocol } | null>(null);
  useEffect(() => heading.current?.focus(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const text = (name: string) => String(data.get(name) ?? "").trim();
    const wholeNumber = (name: string) => {
      if (!data.has(name)) return null;
      const field = form.elements.namedItem(name);
      if (field instanceof HTMLInputElement && field.validity.badInput)
        return Number.NaN;
      const raw = text(name);
      if (!raw) return null;
      return /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
    };
    const parsed = drillProtocolSchema.safeParse({
      title: text("title"),
      category: text("category"),
      setup: text("setup"),
      instructions: text("instructions"),
      estimatedMinutes: wholeNumber("estimatedMinutes"),
      measurementType: measurement,
      attemptsRequired: wholeNumber("attemptsRequired"),
      targetSuccesses: wholeNumber("targetSuccesses"),
      targetStrokes: wholeNumber("targetStrokes"),
    });
    setError("");
    setProblem(null);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const name = String(issue?.path[0] ?? "");
      setProblem({
        name,
        message:
          issue?.code === "custom" && name === "targetSuccesses"
            ? issue.message
            : (inputMessages[name] ?? "Check the drill details."),
      });
      requestAnimationFrame(() => {
        const input = form.elements.namedItem(name);
        if (input instanceof HTMLElement) input.focus();
      });
      return;
    }
    if (
      previous &&
      sameGolfPayload(previous, { ...previous, ...parsed.data })
    ) {
      setError("Change at least one field to save a new version.");
      return;
    }
    if (
      !attempt.current ||
      !sameGolfPayload(attempt.current.protocol, parsed.data)
    ) {
      attempt.current = { id: crypto.randomUUID(), protocol: parsed.data };
    }
    setBusy(true);
    try {
      await save(attempt.current.id, parsed.data);
    } catch (failure) {
      setError(drillWriteError(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header className="page-heading drill-editor-heading">
        <div>
          {previous && <p className="page-context">{previous.title}</p>}
          <h1 ref={heading} tabIndex={-1}>
            {previous ? "New drill version" : "New drill"}
          </h1>
        </div>
      </header>
      <form
        className="drill-editor"
        onInput={(event) => {
          const field = event.target;
          if (
            problem &&
            field instanceof HTMLElement &&
            field.getAttribute("name") === problem.name
          )
            setProblem(null);
          if (error) setError("");
        }}
        onSubmit={(event) => void submit(event)}
        noValidate
      >
        <fieldset disabled={busy} className="drill-editor-fields">
          <div className="drill-editor-basics">
            <EditorField name="title" label="Drill name" problem={problem}>
              {(attributes) => (
                <input
                  {...attributes}
                  required
                  maxLength={120}
                  defaultValue={previous?.title}
                />
              )}
            </EditorField>
            <EditorField name="category" label="Category" problem={problem}>
              {(attributes) => (
                <select
                  {...attributes}
                  required
                  defaultValue={previous?.category ?? "putting"}
                >
                  {Object.entries(drillCategoryLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              )}
            </EditorField>
          </div>
          <EditorField name="setup" label="Setup" problem={problem}>
            {(attributes) => (
              <textarea
                {...attributes}
                rows={2}
                required
                maxLength={1000}
                defaultValue={previous?.setup}
              />
            )}
          </EditorField>
          <EditorField
            name="instructions"
            label="Instructions and scoring"
            hint="Describe what the player does and how they count the result."
            problem={problem}
          >
            {(attributes) => (
              <textarea
                {...attributes}
                rows={3}
                required
                maxLength={1000}
                defaultValue={previous?.instructions}
              />
            )}
          </EditorField>
          <div className="drill-editor-measurement">
            <EditorField
              name="measurement"
              label="Scoring method"
              problem={problem}
            >
              {(attributes) => (
                <select
                  {...attributes}
                  value={measurement}
                  onChange={(event) => {
                    setMeasurement(
                      event.target.value === "strokeCount"
                        ? "strokeCount"
                        : "successCount",
                    );
                    setProblem(null);
                  }}
                >
                  <option value="successCount">
                    Successes out of fixed attempts
                  </option>
                  <option value="strokeCount">Total strokes</option>
                </select>
              )}
            </EditorField>
            <EditorField
              name="estimatedMinutes"
              label="Minutes (optional)"
              problem={problem}
            >
              {(attributes) => (
                <input
                  {...attributes}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={1}
                  defaultValue={previous?.estimatedMinutes ?? ""}
                />
              )}
            </EditorField>
          </div>
          <fieldset
            className="drill-editor-basics"
            hidden={measurement !== "successCount"}
            disabled={measurement !== "successCount"}
          >
            <EditorField
              name="attemptsRequired"
              label="Number of attempts"
              problem={problem}
            >
              {(attributes) => (
                <input
                  {...attributes}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={1}
                  required
                  defaultValue={previous?.attemptsRequired ?? ""}
                />
              )}
            </EditorField>
            <EditorField
              name="targetSuccesses"
              label="Target successes (optional)"
              problem={problem}
            >
              {(attributes) => (
                <input
                  {...attributes}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  defaultValue={previous?.targetSuccesses ?? ""}
                />
              )}
            </EditorField>
          </fieldset>
          <fieldset
            hidden={measurement !== "strokeCount"}
            disabled={measurement !== "strokeCount"}
          >
            <EditorField
              name="targetStrokes"
              label="Maximum strokes (optional)"
              problem={problem}
            >
              {(attributes) => (
                <input
                  {...attributes}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={1}
                  defaultValue={previous?.targetStrokes ?? ""}
                />
              )}
            </EditorField>
          </fieldset>
          {error && (
            <p className="identity-error" role="alert">
              {error}
            </p>
          )}
          <div className="drill-actions drill-editor-actions">
            <button className="button button-primary" type="submit">
              {busy ? "Saving…" : previous ? "Save new version" : "Save drill"}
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
    </>
  );
}
