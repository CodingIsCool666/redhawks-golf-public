import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import { ArrowLeft, CircleCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type {
  CourseLibrary,
  OfficialRoundRepository,
} from "../../application/golf/repositories";
import { officialCorrectionInputSchema } from "../../domain/golf/correction";
import type {
  OfficialCorrection,
  OfficialCorrectionInput,
} from "../../domain/golf/correction";
import type { OfficialRound } from "../../domain/golf/round";
import { GolfDate } from "../practice/ScorecardSummary";
import { readTeeSelection, TeeDescription, TeePicker } from "./EventForms";
import { eventsKey } from "./eventQueryKeys";
import { confirmedOutcomeLabels, resultLabel } from "./resultLabels";
import { roundWriteMessage } from "./roundWrites";

const auditDate = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

export function CoachCorrection({
  uid,
  name,
  slot,
  official,
  courses,
  today,
  editable,
  showPlayedSetup,
  onAcknowledged,
  applySlot,
  back,
}: {
  uid: string;
  name: string;
  slot: OfficialRound;
  official: OfficialRoundRepository;
  courses: CourseLibrary;
  today: string;
  editable: boolean;
  showPlayedSetup: boolean;
  onAcknowledged: () => void;
  applySlot: (slot: OfficialRound) => Promise<void>;
  back: (needsReload: boolean) => void;
}) {
  const [editing, setEditing] = useState<OfficialRound | null>(null);
  const [verified, setVerified] = useState<OfficialCorrection[]>([]);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  const history = useInfiniteQuery({
    queryKey: [...eventsKey(uid), "corrections", slot.id],
    queryFn: ({ pageParam }) => official.listCorrections(slot.id, pageParam),
    initialPageParam: null as number | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    staleTime: 0,
  });
  const receipt = useMutation({
    mutationFn: async (revision: number) => {
      const saved = await official.getCorrectionReceipt(slot.id, revision);
      await applySlot(saved.slot);
      return saved;
    },
    onSuccess: ({ correction, slot: current }) => {
      setVerified((previous) => [correction, ...previous]);
      if (current.resultRevision > correction.resultRevision)
        void history.refetch();
    },
  });
  const acknowledged = receipt.variables;
  const awaitingScore =
    acknowledged !== undefined &&
    (!receipt.isSuccess || slot.resultRevision < acknowledged);
  const records = history.data?.pages.flatMap((page) => page.records) ?? [];
  // The list may still be loading, or may include an entry we just read.
  const corrections = Array.from(
    new Map(
      [...records, ...verified].map((entry) => [entry.id, entry]),
    ).values(),
  ).sort((a, b) => b.resultRevision - a.resultRevision);
  const invalid = history.data?.pages.some((page) => page.invalidCount);

  return (
    <section className="coach-correction" aria-labelledby="correction-player">
      {!editing && (
        <button
          type="button"
          className="text-link"
          onClick={() => back(awaitingScore)}
        >
          <ArrowLeft size={15} aria-hidden="true" /> Score slots
        </button>
      )}
      <header className="correction-heading">
        <div>
          <h2
            className="event-section-title"
            id="correction-player"
            ref={title}
            tabIndex={-1}
          >
            {name}
          </h2>
          {!awaitingScore && (
            <>
              <p className="event-hint">Official result</p>
              <strong className="correction-current-result">
                {resultLabel(slot.result)}
              </strong>
            </>
          )}
          {acknowledged !== undefined && (
            <p className="correction-saved" role="status">
              <CircleCheck size={17} aria-hidden="true" />
              Correction saved.
              {receipt.isPaused && " Reconnect to load the updated result."}
              {receipt.isPending &&
                !receipt.isPaused &&
                " Loading the updated result…"}
            </p>
          )}
        </div>
        {editable && !editing && !awaitingScore && (
          <button
            className="button button-primary"
            type="button"
            onClick={() => {
              receipt.reset();
              setEditing(slot);
            }}
          >
            Make correction
          </button>
        )}
      </header>
      {showPlayedSetup && !awaitingScore && (
        <div className="correction-setup">
          <p className="event-hint">Played setup</p>
          <GolfDate value={slot.playedOn} />
          <TeeDescription snapshot={slot.courseSnapshot} />
        </div>
      )}
      {editing && editable && (
        <CorrectionForm
          uid={uid}
          courses={courses}
          slot={editing}
          today={today}
          cancel={() => {
            setEditing(null);
            title.current?.focus();
          }}
          save={async (input) => {
            await official.correctResult(uid, editing.id, input);
            onAcknowledged();
            setEditing(null);
            receipt.mutate(input.baseResultRevision + 1);
            title.current?.focus();
          }}
        />
      )}
      <section aria-labelledby="correction-history-title">
        <h3 className="event-section-title" id="correction-history-title">
          Correction history
        </h3>
        {receipt.isError && (
          <div className="correction-load-error">
            <p role="alert">
              The updated result and history couldn’t be loaded.
            </p>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => {
                receipt.mutate(receipt.variables);
                title.current?.focus();
              }}
            >
              Load saved correction
            </button>
          </div>
        )}
        {(history.isPending || (history.isFetching && !corrections.length)) && (
          <p className="event-empty" role="status">
            {verified.length
              ? "Loading earlier corrections…"
              : "Loading corrections…"}
          </p>
        )}
        {history.isError && !history.isFetchNextPageError && (
          <div className="event-empty" role="alert">
            <p>Corrections couldn’t be loaded.</p>
            <button
              type="button"
              className="text-link"
              onClick={() => void history.refetch()}
            >
              Try again
            </button>
          </div>
        )}
        {invalid && (
          <p className="identity-error event-message" role="alert">
            Some corrections couldn’t be read.
          </p>
        )}
        {history.isSuccess &&
          !invalid &&
          !awaitingScore &&
          !history.isFetching &&
          corrections.length === 0 &&
          !history.hasNextPage && (
            <p className="event-empty">No corrections recorded.</p>
          )}
        {corrections.length > 0 && (
          <ul
            className="entry-roster-list entry-slot-list"
            aria-label="Recorded corrections"
          >
            {corrections.map((entry) => (
              <li key={entry.id} className="correction-history-row">
                <strong className="entry-player-name">{entry.reason}</strong>
                <p className="event-hint">
                  <time dateTime={new Date(entry.correctedAt).toISOString()}>
                    {auditDate.format(entry.correctedAt)} UTC
                  </time>
                  {entry.correctedBy === uid ? " · You" : " · Coach"}
                </p>
                <dl className="correction-before-after">
                  <div>
                    <dt>Before</dt>
                    <dd>{resultLabel(entry.oldResult)}</dd>
                    {entry.oldPlayedOn !== entry.newPlayedOn && (
                      <dd>
                        <GolfDate value={entry.oldPlayedOn} />
                      </dd>
                    )}
                    {entry.oldSnapshot && (
                      <dd>
                        <TeeDescription snapshot={entry.oldSnapshot} />
                      </dd>
                    )}
                  </div>
                  <div>
                    <dt>After</dt>
                    <dd>{resultLabel(entry.newResult)}</dd>
                    {entry.oldPlayedOn !== entry.newPlayedOn && (
                      <dd>
                        <GolfDate value={entry.newPlayedOn} />
                      </dd>
                    )}
                    {entry.newSnapshot && (
                      <dd>
                        <TeeDescription snapshot={entry.newSnapshot} />
                      </dd>
                    )}
                  </div>
                </dl>
              </li>
            ))}
          </ul>
        )}
        {history.hasNextPage && (
          <button
            type="button"
            className="text-link"
            disabled={history.isFetching}
            onClick={() => void history.fetchNextPage()}
          >
            {history.isFetchingNextPage
              ? "Loading corrections…"
              : history.isFetchNextPageError
                ? "Retry loading corrections"
                : "Load earlier corrections"}
          </button>
        )}
      </section>
    </section>
  );
}

function CorrectionForm({
  uid,
  courses,
  slot,
  today,
  cancel,
  save,
}: {
  uid: string;
  courses: CourseLibrary;
  slot: OfficialRound;
  today: string;
  cancel: () => void;
  save: (input: OfficialCorrectionInput) => Promise<void>;
}) {
  const [outcome, setOutcome] = useState<string>(slot.result.outcome);
  const [changeTee, setChangeTee] = useState(false);
  const [invalid, setInvalid] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const mutation = useMutation({ mutationFn: save });
  useEffect(() => heading.current?.focus(), []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutation.isPending) return;
    mutation.reset();
    const form = new FormData(event.currentTarget);
    const gross = form.get("grossScore");
    const input = officialCorrectionInputSchema.safeParse({
      result: {
        outcome,
        grossScore: gross === null || gross === "" ? null : Number(gross),
      },
      playedOn: form.get("playedOn"),
      reason: String(form.get("reason") ?? "")
        .trim()
        .replace(/[\r\n\t]+/g, " "),
      tee: changeTee ? readTeeSelection(form) : null,
      baseResultRevision: slot.resultRevision,
    });
    if (!input.success) {
      setInvalid(
        "Check the outcome, date and reason before saving the correction.",
      );
      return;
    }
    setInvalid("");
    mutation.mutate(input.data);
  }

  return (
    <section
      className="event-form-panel"
      aria-labelledby="result-correction-form-title"
    >
      <h3 id="result-correction-form-title" ref={heading} tabIndex={-1}>
        Correct official result
      </h3>
      <form onSubmit={submit}>
        <fieldset className="event-form-fields" disabled={mutation.isPending}>
          <div className="correction-fields">
            <label>
              Outcome
              <select
                value={outcome}
                onChange={(change) => setOutcome(change.target.value)}
              >
                {Object.entries(confirmedOutcomeLabels).map(([key, label]) => (
                  <option value={key} key={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Gross strokes
              <input
                name="grossScore"
                type="number"
                min={1}
                max={500}
                step={1}
                inputMode="numeric"
                key={outcome}
                defaultValue={
                  outcome === "completed" ? (slot.result.grossScore ?? "") : ""
                }
                disabled={outcome !== "completed"}
                required={outcome === "completed"}
              />
            </label>
          </div>
          <label>
            Played date
            <input
              name="playedOn"
              type="date"
              max={today}
              defaultValue={slot.playedOn}
              required
            />
          </label>
          <button
            type="button"
            className="text-link correction-tee-action"
            aria-expanded={changeTee}
            onClick={() => setChangeTee(!changeTee)}
          >
            {changeTee ? "Keep saved tee" : "Change course or tee"}
          </button>
          {changeTee && <TeePicker uid={uid} courses={courses} />}
          <label>
            Reason for correction
            <textarea name="reason" rows={3} maxLength={500} required />
          </label>
        </fieldset>
        {(invalid || mutation.isError) && (
          <p className="identity-error event-message" role="alert">
            {invalid ||
              roundWriteMessage(
                mutation.error,
                "Couldn’t save the correction. Check your connection and retry.",
              )}
          </p>
        )}
        <div className="event-actions">
          <button
            className="button button-primary"
            disabled={mutation.isPending}
          >
            {mutation.isPending ? "Saving correction…" : "Save correction"}
          </button>
          <button
            className="button button-secondary"
            type="button"
            disabled={mutation.isPending}
            onClick={cancel}
          >
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}
