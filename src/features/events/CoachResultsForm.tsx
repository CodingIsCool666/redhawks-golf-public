import { useMutation } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { OfficialRoundRepository } from "../../application/golf/repositories";
import { coachResultInputSchema } from "../../domain/golf/round";
import type { CoachResultInput, OfficialRound } from "../../domain/golf/round";
import { roundWriteMessage, saveRoundRows } from "./roundWrites";
import { confirmedOutcomeLabels } from "./resultLabels";

type ResultRow = { slot: OfficialRound; name: string };
type ResultFields = { outcome: string; gross: string };
type ReviewRow = ResultRow & { input: CoachResultInput };
type ConfirmationBatch = { playerIds: string[]; failures: string[] };

function confirmationSummary({ playerIds, failures }: ConfirmationBatch) {
  return `${playerIds.length - failures.length} of ${playerIds.length} results confirmed.`;
}

export function CoachResultsForm({
  uid,
  official,
  rows,
  loadSlots,
  back,
}: {
  uid: string;
  official: OfficialRoundRepository;
  rows: ResultRow[];
  loadSlots: (playerIds: readonly string[]) => Promise<void>;
  back: () => void;
}) {
  const [entered, setEntered] = useState<ReadonlyMap<string, ResultFields>>(
    () => new Map(),
  );
  const [invalid, setInvalid] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  const [review, setReview] = useState<ReviewRow[] | null>(null);
  const [failure, setFailure] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [processed, setProcessed] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);

  const savedSlots = useMutation({
    mutationFn: (batch: ConfirmationBatch) => loadSlots(batch.playerIds),
    onSuccess: (_, batch) => {
      if (!batch.failures.length) {
        back();
        return;
      }
      setFailure(batch.failures);
      setNotice(confirmationSummary(batch));
      setReview(null);
    },
  });
  const confirmation = useMutation({
    mutationFn: async (selected: ReviewRow[]) => {
      setProcessed(0);
      setFailure([]);
      const errors = await saveRoundRows(
        selected,
        ({ slot, input }) => official.confirmResult(uid, slot.id, input),
        setProcessed,
      );
      return {
        playerIds: selected.map(({ slot }) => slot.playerId),
        failures: errors.map(
          ({ row, error }) =>
            row.name +
            " — " +
            roundWriteMessage(
              error,
              "Couldn’t confirm this result. Try again.",
            ),
        ),
      };
    },
    onSuccess: (batch) => savedSlots.mutate(batch),
  });
  const acknowledged = confirmation.data;
  useEffect(() => heading.current?.focus(), [review, acknowledged]);

  function setField(id: string, fields: ResultFields) {
    setEntered((previous) => new Map(previous).set(id, fields));
    setInvalid((previous) => {
      const next = new Map(previous);
      next.delete(id);
      return next;
    });
  }

  function reviewRows(submission: FormEvent<HTMLFormElement>) {
    submission.preventDefault();
    const errors = new Map<string, string>();
    const selected: ReviewRow[] = [];
    for (const row of rows) {
      const fields = entered.get(row.slot.id);
      if (!fields?.outcome) continue;
      const input = coachResultInputSchema.safeParse({
        outcome: fields.outcome,
        grossScore: fields.gross === "" ? null : Number(fields.gross),
      });
      if (!input.success) {
        errors.set(row.slot.id, "Enter a whole score from 1 to 500.");
      } else {
        selected.push({ ...row, input: input.data });
      }
    }
    setInvalid(errors);
    setNotice(
      selected.length === 0 && errors.size === 0
        ? "Choose an outcome for at least one player."
        : "",
    );
    if (selected.length && !errors.size) {
      confirmation.reset();
      savedSlots.reset();
      setFailure([]);
      setReview(selected);
    }
  }

  return (
    <section
      className="score-result-entry"
      aria-labelledby="result-entry-title"
    >
      {!confirmation.isPending && (!review || !acknowledged) && (
        <button type="button" className="text-link" onClick={back}>
          <ArrowLeft size={15} aria-hidden="true" /> Score slots
        </button>
      )}
      <h2
        className="event-section-title"
        id="result-entry-title"
        tabIndex={-1}
        ref={heading}
      >
        {review ? "Review results" : "Enter results"}
      </h2>
      {review ? (
        <>
          {!acknowledged && (
            <p className="event-hint result-entry-hint">
              Check these against the posted results before confirming.
            </p>
          )}
          <ul
            className="entry-roster-list entry-slot-list"
            aria-label={
              acknowledged ? "Submitted results" : "Results to confirm"
            }
          >
            {review.map(({ slot, name, input }) => (
              <li key={slot.id}>
                <div className="entry-slot-row">
                  <strong className="entry-player-name">{name}</strong>
                  <span className="slot-row-status">
                    {input.grossScore === null
                      ? confirmedOutcomeLabels[input.outcome]
                      : `${input.grossScore} strokes`}
                  </span>
                </div>
              </li>
            ))}
          </ul>
          {confirmation.isPending && (
            <p className="event-hint slot-progress" role="status">
              {processed} of {review.length} attempted
            </p>
          )}
          {acknowledged ? (
            <>
              <p className="event-hint event-message" role="status">
                {confirmationSummary(acknowledged)}
                {savedSlots.isPaused && " Reconnect to load score slots."}
                {savedSlots.isPending &&
                  !savedSlots.isPaused &&
                  " Loading score slots…"}
              </p>
              {savedSlots.isError && (
                <>
                  <p className="identity-error event-message" role="alert">
                    The score slots couldn’t load.
                  </p>
                  <button
                    className="button button-secondary"
                    type="button"
                    onClick={() => savedSlots.mutate(acknowledged)}
                  >
                    Reload score slots
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              {confirmation.isError && (
                <p className="identity-error event-message" role="alert">
                  Confirmation was interrupted. Check the saved scores in Score
                  slots.
                </p>
              )}
              <div className="event-actions result-entry-actions">
                <button
                  className="button button-primary"
                  type="button"
                  disabled={confirmation.isPending}
                  onClick={() => confirmation.mutate(review)}
                >
                  {confirmation.isPending
                    ? "Confirming…"
                    : `Confirm ${review.length} ${review.length === 1 ? "result" : "results"}`}
                </button>
                <button
                  className="button button-secondary"
                  type="button"
                  disabled={confirmation.isPending}
                  onClick={() => setReview(null)}
                >
                  Edit results
                </button>
              </div>
            </>
          )}
        </>
      ) : (
        <form onSubmit={reviewRows} noValidate>
          <p className="event-hint result-entry-hint">
            Enter the posted scores and outcomes. Leave any result you are still
            waiting on blank.
          </p>
          {notice && (
            <p className="event-hint event-message" role="status">
              {notice}
            </p>
          )}
          {failure.length > 0 && (
            <ul className="identity-error result-entry-hint" role="alert">
              {failure.map((message, index) => (
                <li key={index}>{message}</li>
              ))}
            </ul>
          )}
          <ul
            className="entry-roster-list result-entry-list"
            aria-label="Pending results"
          >
            {rows.map(({ slot, name }) => {
              const fields = entered.get(slot.id) ?? { outcome: "", gross: "" };
              const error = invalid.get(slot.id);
              return (
                <li
                  className="result-entry-row event-form-fields"
                  key={slot.id}
                >
                  <div className="result-entry-player">
                    <strong className="entry-player-name">{name}</strong>
                    {slot.supplemental.status !== "invalid" &&
                      slot.supplemental.detail.mode !== "none" && (
                        <span className="event-hint">
                          Player scorecard{" "}
                          {slot.supplemental.detail.reportedGross}
                        </span>
                      )}
                  </div>
                  <label>
                    Outcome
                    <select
                      aria-label={"Outcome for " + name}
                      value={fields.outcome}
                      onChange={(change) =>
                        setField(slot.id, {
                          outcome: change.target.value,
                          gross:
                            change.target.value === "completed"
                              ? fields.gross
                              : "",
                        })
                      }
                    >
                      <option value="">Choose outcome</option>
                      {Object.entries(confirmedOutcomeLabels).map(
                        ([key, label]) => (
                          <option value={key} key={key}>
                            {label}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  <label>
                    Gross strokes
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={500}
                      step={1}
                      aria-label={"Gross strokes for " + name}
                      aria-invalid={error ? true : undefined}
                      aria-describedby={error ? `error-${slot.id}` : undefined}
                      disabled={fields.outcome !== "completed"}
                      value={fields.gross}
                      onChange={(change) =>
                        setField(slot.id, {
                          ...fields,
                          gross: change.target.value,
                        })
                      }
                    />
                  </label>
                  {error && (
                    <p
                      id={`error-${slot.id}`}
                      className="identity-error event-message"
                      role="alert"
                    >
                      {error}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          {rows.length > 0 && (
            <div className="event-actions result-entry-actions">
              <button className="button button-primary" type="submit">
                Review results
              </button>
            </div>
          )}
        </form>
      )}
    </section>
  );
}
