import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useDraftUpdateGuard } from "../../app/draftUpdateGuard";
import { ArrowLeft, Check, ChevronDown, HardDrive } from "lucide-react";
import { useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type {
  OfficialRoundRepository,
  PracticeRepository,
} from "../../application/golf/repositories";
import {
  canReviewOfficialDraft,
  validateDraftSubmission,
} from "../../domain/golf/draft";
import type { RoundDraft, RoundDraftContent } from "../../domain/golf/draft";
import type { AssignedRound } from "../../domain/golf/event";
import {
  emptyQuickCounts,
  recordedStrokesInside160,
} from "../../domain/golf/round";
import type {
  OfficialRound,
  PracticeRound,
  ShortGameCard,
} from "../../domain/golf/round";
import {
  holeKey,
  officialRoundIdSchema,
  practiceIdSchema,
} from "../../domain/golf/values";
import { DraftRepositoryError } from "../../infrastructure/local/roundDrafts";
import { DetailedScore } from "./DetailedScore";
import { AssignedScorecard, OfficialResultSummary } from "./AssignedRounds";
import { SavedRoundActions } from "./SavedRoundActions";
import { ShortGameFields } from "./ShortGameFields";
import { GolfDate, ScorecardSummary } from "./ScorecardSummary";
import type { PracticeDrafts } from "./practiceDrafts";
import {
  officialRoundKey,
  practiceDraftKey,
  practiceRoundKey,
} from "./practiceQueryKeys";
import {
  hasInvalidScoreNumber,
  optionalNumber,
  readShortGame,
} from "./scoreFields";

type Counts = typeof emptyQuickCounts;
type SaveDraft = (detail: RoundDraftContent["draftDetail"]) => Promise<void>;
const draftSaveLabels = {
  saved: "Draft saved on this device",
  saving: "Saving draft…",
  invalid: "Fix the invalid number to save these changes.",
  failed: "Draft changes need attention",
} as const;

export function DraftScore({
  uid,
  drafts,
  rounds,
  official,
  activeSeasonId,
  today,
  localOnly,
  retry,
}: {
  uid: string;
  drafts: PracticeDrafts;
  rounds: PracticeRepository;
  official: OfficialRoundRepository;
  activeSeasonId: string | null;
  today: string | null;
  localOnly: boolean;
  retry: (draft: RoundDraft, immediate?: boolean) => Promise<void>;
}) {
  const { roundId } = useParams();
  const id = practiceIdSchema.safeParse(roundId);
  const slotId = officialRoundIdSchema.safeParse(roundId);
  const draftId = id.data ?? slotId.data;
  const round = useQuery({
    queryKey: [...practiceDraftKey(uid), roundId],
    queryFn: () => (draftId ? drafts.get(draftId) : Promise.resolve(null)),
    networkMode: "always",
  });
  const conflictOperation =
    round.data?.syncState === "conflict" ? round.data.operationId : null;
  const conflict = conflictOperation !== null;
  const detailKey = conflict
    ? ["detail", roundId, "conflict", conflictOperation]
    : ["detail", roundId];
  const remote = useQuery({
    queryKey: [...practiceRoundKey(uid), ...detailKey],
    enabled:
      !localOnly &&
      id.success &&
      round.isSuccess &&
      (round.data === null || conflict),
    queryFn: () =>
      id.success ? rounds.getPractice(id.data) : Promise.resolve(null),
    staleTime: 0,
  });
  const assigned = useQuery({
    queryKey: [...officialRoundKey(uid), ...detailKey],
    enabled: !localOnly && slotId.success && round.isSuccess,
    queryFn: () =>
      slotId.success
        ? official.getAssignedRound(uid, slotId.data)
        : Promise.resolve(null),
    ...(conflict ? { staleTime: 0 } : {}),
  });

  if (round.isPending) return <p role="status">Opening your round…</p>;
  if (round.isError)
    return (
      <p role="alert">
        This device couldn’t open the round.{" "}
        <button className="text-link" onClick={() => void round.refetch()}>
          Try again
        </button>
      </p>
    );
  if (!round.data) {
    if (slotId.success && !localOnly) {
      if (assigned.isPaused)
        return <p role="status">Reconnect to open your assigned round.</p>;
      if (
        assigned.isPending ||
        (assigned.isFetching &&
          assigned.data?.slot.supplemental.status === "absent")
      )
        return <p role="status">Opening your assigned round…</p>;
      if (assigned.isError) {
        return (
          <section className="entry-shell">
            <h1>Assigned round unavailable</h1>
            <p className="entry-hint" role="alert">
              Check your connection and confirm the round is assigned to you.
            </p>
            <button
              className="text-link"
              type="button"
              onClick={() => void assigned.refetch()}
            >
              Try again
            </button>
            <Link className="entry-back" to="/player/rounds">
              <ArrowLeft size={17} aria-hidden="true" /> Back to rounds
            </Link>
          </section>
        );
      }
      if (assigned.data)
        return (
          <AssignedScorecard
            assigned={assigned.data}
            uid={uid}
            drafts={drafts}
            seasonId={activeSeasonId}
            today={today}
          />
        );
    }
    if (id.success && remote.fetchStatus === "fetching")
      return <p role="status">Opening the saved round…</p>;
    if (
      !localOnly &&
      remote.isSuccess &&
      remote.data?.recordState === "active" &&
      remote.data.kind === "practice"
    ) {
      const saved = remote.data;
      return (
        <section className="entry-shell">
          <RoundHeading
            course={saved.courseSnapshot.courseName}
            length={saved.courseSnapshot.length}
            date={saved.playedOn}
            tee={saved.courseSnapshot.teeLabel}
          />
          <p
            className="entry-save-status"
            data-save-state="saved"
            role="status"
          >
            <Check size={16} aria-hidden="true" /> Saved to the team
          </p>
          <ScorecardSummary
            detail={saved.detail}
            course={saved.courseSnapshot}
          />
          {activeSeasonId === saved.seasonId && (
            <SavedRoundActions
              round={saved}
              uid={uid}
              drafts={drafts}
              rounds={rounds}
            />
          )}
        </section>
      );
    }
    return (
      <section className="entry-shell">
        <h1>Round unavailable</h1>
        {draftId && (
          <p className="entry-hint">
            Check your connection or return to your rounds.
          </p>
        )}
        <Link className="entry-back" to="/player/rounds">
          <ArrowLeft size={17} aria-hidden="true" /> Back to rounds
        </Link>
      </section>
    );
  }
  const checking = id.success ? remote : assigned;
  let conflictStatus: ReactNode = null;
  if (conflict) {
    if (localOnly || checking.isPaused) {
      conflictStatus = (
        <p className="entry-hint" role="status">
          Reconnect to check the team’s saved scorecard.
        </p>
      );
    } else if (checking.isPending || checking.isFetching) {
      conflictStatus = (
        <p className="entry-hint" role="status">
          Checking the team’s saved scorecard…
        </p>
      );
    } else if (checking.isError) {
      conflictStatus = (
        <p className="entry-hint" role="alert">
          The team’s saved scorecard couldn’t be loaded.{" "}
          <button
            className="text-link"
            type="button"
            onClick={() => void checking.refetch()}
          >
            Try again
          </button>
        </p>
      );
    }
  }
  const showTeamScore = !localOnly && conflictStatus === null;
  return (
    <RoundScoreEditor
      key={round.data.roundId}
      uid={uid}
      draft={round.data}
      drafts={drafts}
      retry={retry}
      canSync={!localOnly}
      assigned={showTeamScore ? (assigned.data ?? null) : null}
      conflictStatus={conflictStatus}
      serverConflict={
        conflict &&
        showTeamScore &&
        remote.data?.recordState === "active" &&
        remote.data.kind === "practice"
          ? remote.data
          : null
      }
    />
  );
}

function RoundHeading({
  course,
  length,
  date,
  tee,
  kind = "practice",
  eventName,
}: {
  course: string;
  length: number;
  date: string;
  tee: string | null;
  kind?: RoundDraft["kind"];
  eventName?: string | undefined;
}) {
  return (
    <>
      <Link className="entry-back" to="/player/rounds">
        <ArrowLeft size={17} aria-hidden="true" /> Rounds
      </Link>
      <header className="entry-heading">
        <p className="practice-overline">
          {kind === "practice"
            ? "Practice"
            : kind === "qualifier"
              ? "Qualifier"
              : "Tournament"}{" "}
          · {length} holes
        </p>
        <h1 id="round-score-title">{eventName ?? course}</h1>
        <p className="entry-hint">
          {eventName ? course + " · " : ""}
          <GolfDate value={date} />
          {tee ? " · " + tee : ""}
        </p>
      </header>
    </>
  );
}

function RoundScoreEditor({
  uid,
  draft,
  drafts,
  retry,
  canSync,
  serverConflict,
  assigned,
  conflictStatus,
}: {
  uid: string;
  draft: RoundDraft;
  drafts: PracticeDrafts;
  retry: (draft: RoundDraft, immediate?: boolean) => Promise<void>;
  canSync: boolean;
  serverConflict: PracticeRound | null;
  assigned: AssignedRound | null;
  conflictStatus: ReactNode;
}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const latest = useRef(draft);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const lastEdit = useRef(0);
  const [status, setStatus] = useState<keyof typeof draftSaveLabels>("saved");
  const [failure, setFailure] = useState("");
  const [review, setReview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  useDraftUpdateGuard(
    submitting || (draft.syncState === "editing" && status !== "saved"),
  );

  function saveDraft(detail: RoundDraftContent["draftDetail"]) {
    const edit = ++lastEdit.current;
    setStatus("saving");
    setFailure("");
    const save = saveQueue.current.then(async () => {
      const current = latest.current;
      if (JSON.stringify(current.draftDetail) === JSON.stringify(detail)) {
        if (edit === lastEdit.current) setStatus("saved");
        return;
      }
      const updated = await drafts.saveEdits(
        current.roundId,
        current.draftRevision,
        {
          mode: detail.mode,
          playedOn: current.playedOn,
          courseSnapshot: current.courseSnapshot,
          draftDetail: detail,
        },
      );
      latest.current = updated;
      client.setQueryData([...practiceDraftKey(uid), updated.roundId], updated);
      void client.invalidateQueries({
        queryKey: practiceDraftKey(uid),
        exact: true,
      });
      if (edit === lastEdit.current) setStatus("saved");
    });
    saveQueue.current = save.catch((error: unknown) => {
      if (edit === lastEdit.current) {
        setStatus("failed");
        setFailure(
          error instanceof DraftRepositoryError
            ? error.message
            : "Your changes couldn’t be saved on this device.",
        );
      }
    });
    return save;
  }

  function markInvalidNumber() {
    lastEdit.current += 1;
    setStatus("invalid");
    setFailure("");
  }

  async function submitRound() {
    setSubmitting(true);
    setFailure("");
    try {
      await saveQueue.current;
      const current = latest.current;
      const pending = await drafts.freeze(
        current.roundId,
        current.draftRevision,
        crypto.randomUUID(),
      );
      client.setQueryData([...practiceDraftKey(uid), pending.roundId], pending);
      void client.invalidateQueries({
        queryKey: practiceDraftKey(uid),
        exact: true,
      });
      await retry(pending);
    } catch (error) {
      setFailure(
        error instanceof DraftRepositoryError
          ? error.message
          : "The draft couldn’t be updated. Try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function discardDraft() {
    setSubmitting(true);
    setFailure("");
    try {
      await saveQueue.current;
      const current = draft.syncState === "conflict" ? draft : latest.current;
      await drafts.discard(current.roundId, current.draftRevision);
      void client.invalidateQueries({ queryKey: practiceDraftKey(uid) });
      setDiscarding(false);
      if (!serverConflict && current.baseResultRevision === null)
        void navigate("/player/rounds", { replace: true });
    } catch (error) {
      setFailure(
        error instanceof DraftRepositoryError
          ? error.message
          : "This draft couldn’t be discarded.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function reviewOfficialResult(slot: OfficialRound) {
    setSubmitting(true);
    setFailure("");
    try {
      const updated = await drafts.reopenOfficialReview(
        draft.roundId,
        draft.draftRevision,
        slot,
      );
      latest.current = updated;
      setReview(true);
      client.setQueryData([...practiceDraftKey(uid), draft.roundId], updated);
      void client.invalidateQueries({
        queryKey: practiceDraftKey(uid),
        exact: true,
      });
    } catch (error) {
      setFailure(
        error instanceof DraftRepositoryError
          ? error.message
          : "The scorecard couldn’t be reopened.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const validation =
    review && draft.syncState === "editing"
      ? validateDraftSubmission(draft)
      : null;
  const conflict = draft.syncState === "conflict";
  const localScorecard = draft.frozenSubmission && (
    <ScorecardSummary
      detail={draft.frozenSubmission.detail}
      course={draft.courseSnapshot}
    />
  );
  const slot = assigned?.slot;
  const officialPart = slot?.supplemental;
  const conflictDetail =
    serverConflict?.detail ??
    (officialPart &&
    officialPart.status !== "invalid" &&
    officialPart.detail.mode !== "none"
      ? officialPart.detail
      : null);
  const conflictCourse = serverConflict?.courseSnapshot ?? slot?.courseSnapshot;
  const officialTotal = slot?.result.grossScore ?? null;

  return (
    <section
      className={conflict ? "entry-shell conflict-entry" : "entry-shell"}
      aria-labelledby="round-score-title"
    >
      <RoundHeading
        course={draft.courseSnapshot.courseName}
        length={draft.courseSnapshot.length}
        date={draft.playedOn}
        tee={draft.courseSnapshot.teeLabel}
        kind={draft.kind}
        eventName={assigned?.event.name}
      />
      <p
        className="entry-save-status"
        data-save-state={
          draft.syncState === "editing" ? status : draft.syncState
        }
        role="status"
      >
        {draft.syncState === "editing" && status === "saved" ? (
          <Check size={16} aria-hidden="true" />
        ) : (
          <HardDrive size={16} aria-hidden="true" />
        )}
        {draft.syncState === "editing"
          ? draftSaveLabels[status]
          : syncLabel(draft, canSync)}
      </p>
      {failure && (
        <p className="identity-error" role="alert">
          {failure}
        </p>
      )}
      {draft.syncState !== "editing" ? (
        <>
          {conflict ? (
            <div
              className="scorecard-conflict"
              role="group"
              aria-label="Compare scorecards"
            >
              <section aria-labelledby="local-scorecard-title">
                <h2
                  className="scorecard-review-title"
                  id="local-scorecard-title"
                >
                  This device’s scorecard
                </h2>
                {localScorecard}
              </section>
              <section aria-labelledby="team-scorecard-title">
                <h2
                  className="scorecard-review-title"
                  id="team-scorecard-title"
                >
                  Team’s saved scorecard
                </h2>
                {conflictStatus}
                {conflictStatus === null && !slot && !serverConflict && (
                  <p className="entry-hint">
                    There’s no active team scorecard to compare.
                  </p>
                )}
                {slot && <OfficialResultSummary slot={slot} />}
                {conflictDetail && conflictCourse && (
                  <ScorecardSummary
                    detail={conflictDetail}
                    course={conflictCourse}
                  />
                )}
                {slot && canReviewOfficialDraft(draft, slot) && (
                  <button
                    type="button"
                    className="button button-primary"
                    disabled={submitting}
                    onClick={() => void reviewOfficialResult(slot)}
                  >
                    Review with coach result
                  </button>
                )}
              </section>
            </div>
          ) : (
            localScorecard
          )}
          {canSync &&
            (draft.syncState === "pending" ||
              draft.syncState === "failedRetryable") && (
              <button
                type="button"
                className="button button-secondary"
                onClick={() =>
                  void retry(draft, true).catch(() =>
                    setFailure("Draft storage couldn’t complete the retry."),
                  )
                }
              >
                Retry sync
              </button>
            )}
        </>
      ) : review ? (
        <>
          <h2 className="scorecard-review-title">Review round</h2>
          {validation?.success ? (
            <>
              {officialTotal !== null &&
                officialTotal !== validation.data.detail.reportedGross && (
                  <p className="entry-hint official-score-note" role="status">
                    The coach-confirmed total is {officialTotal}. Your scorecard
                    shows {validation.data.detail.reportedGross}.
                  </p>
                )}
              <ScorecardSummary
                detail={validation.data.detail}
                course={draft.courseSnapshot}
              />
            </>
          ) : (
            <p className="identity-error" role="alert">
              Complete the scorecard and check the recorded stats before saving.
            </p>
          )}
          <div className="hole-actions">
            <button
              className="button button-secondary"
              type="button"
              disabled={submitting}
              onClick={() => setReview(false)}
            >
              Edit score
            </button>
            <button
              className="button button-primary"
              type="button"
              disabled={
                !validation?.success || status !== "saved" || submitting
              }
              onClick={() => void submitRound()}
            >
              {submitting
                ? "Saving…"
                : draft.kind === "practice"
                  ? "Save round"
                  : "Save my scorecard"}
            </button>
          </div>
        </>
      ) : draft.draftDetail.mode === "quick" ? (
        <QuickScore
          initial={draft.draftDetail}
          draft={draft}
          save={saveDraft}
          onInvalidNumber={markInvalidNumber}
          review={() => setReview(true)}
        />
      ) : (
        <DetailedScore
          draft={draft}
          initial={draft.draftDetail}
          save={saveDraft}
          onInvalidNumber={markInvalidNumber}
          review={() => setReview(true)}
        />
      )}
      {(draft.syncState === "editing" || draft.syncState === "conflict") &&
        (discarding ? (
          <section
            className="remove-confirmation"
            aria-labelledby="discard-round-title"
          >
            <h2 id="discard-round-title">Discard this draft?</h2>
            <p>The changes stored on this device will be removed.</p>
            <div className="hole-actions">
              <button
                className="button button-secondary"
                type="button"
                disabled={submitting}
                onClick={() => setDiscarding(false)}
              >
                Keep draft
              </button>
              <button
                className="button button-primary"
                type="button"
                disabled={submitting}
                onClick={() => void discardDraft()}
              >
                Discard draft
              </button>
            </div>
          </section>
        ) : (
          <button
            className="text-link discard-link"
            type="button"
            disabled={submitting}
            onClick={() => setDiscarding(true)}
          >
            Discard draft
          </button>
        ))}
    </section>
  );
}

function syncLabel(draft: RoundDraft, canSync: boolean) {
  if (draft.syncState === "syncing" && canSync)
    return draft.kind === "practice"
      ? "Sending round to the team…"
      : "Sending scorecard to the team…";
  if (draft.syncState === "conflict")
    return "The team’s round changed. Your draft is still on this device.";
  if (draft.syncState === "blocked")
    return draft.lastErrorCode === "resource-exhausted"
      ? "The team service reached its usage limit. This draft is still on this device."
      : "This round couldn’t be accepted. This draft is still on this device.";
  return "Saved on this device. Waiting to sync.";
}

const countFields = [
  {
    name: "Fairways",
    count: "firHits",
    coverage: "firOpportunities",
    countLabel: "Hit",
    coverageLabel: "Recorded opportunities",
  },
  {
    name: "Greens in regulation",
    count: "girHits",
    coverage: "girRecordedHoles",
    countLabel: "Hit",
    coverageLabel: "Recorded holes",
  },
  {
    name: "Putting",
    count: "putts",
    coverage: "puttingRecordedHoles",
    countLabel: "Total putts",
    coverageLabel: "Recorded holes",
  },
  {
    name: "Three-putts",
    count: "threePuttHoles",
    coverage: "threePuttRecordedHoles",
    countLabel: "Holes with 3+ putts",
    coverageLabel: "Recorded holes",
  },
  {
    name: "Scrambling",
    count: "scrambleSuccesses",
    coverage: "scrambleOpportunities",
    countLabel: "Par or better after a miss",
    coverageLabel: "Missed greens recorded",
  },
  {
    name: "Penalties",
    count: "penalties",
    coverage: "penaltyRecordedHoles",
    countLabel: "Penalty strokes",
    coverageLabel: "Recorded holes",
  },
] as const satisfies ReadonlyArray<{
  name: string;
  count: keyof Counts;
  coverage: keyof Counts;
  countLabel: string;
  coverageLabel: string;
}>;

function readQuick(values: FormData, shortGame: ShortGameCard | undefined) {
  const counts = { ...emptyQuickCounts };
  for (const field of countFields) {
    counts[field.count] = optionalNumber(values, field.count);
    counts[field.coverage] = optionalNumber(values, field.coverage);
  }
  return {
    mode: "quick" as const,
    reportedGross: optionalNumber(values, "reportedGross"),
    counts,
    ...(shortGame ? { shortGame } : {}),
  };
}

function QuickScore({
  initial,
  draft,
  save,
  onInvalidNumber,
  review,
}: {
  initial: Extract<RoundDraft["draftDetail"], { mode: "quick" }>;
  draft: RoundDraft;
  save: SaveDraft;
  onInvalidNumber: () => void;
  review: () => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [shortGame, setShortGame] = useState(initial.shortGame);
  const holeNumbers = draft.courseSnapshot.holeNumbers;
  const [hole, setHole] = useState(holeNumbers[0] ?? 1);
  const key = holeKey(hole);

  function read(form: HTMLFormElement) {
    const values = new FormData(form);
    const updated = readShortGame(values, shortGame, key);
    setShortGame(updated);
    return readQuick(values, updated);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    const detail = read(event.currentTarget);
    if (
      detail.reportedGross !== null &&
      recordedStrokesInside160(detail.shortGame) > detail.reportedGross
    ) {
      setError("Strokes from inside 160 must fit within the total score.");
      return;
    }
    const validated = validateDraftSubmission({
      ...draft,
      draftDetail: detail,
    });
    if (!validated.success) {
      setError(
        "Check the total and enter both numbers for any stat you recorded.",
      );
      return;
    }
    setBusy(true);
    try {
      await save(detail);
      review();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="entry-form"
      onSubmit={(event) =>
        void submit(event).catch(() => {
          /* The draft error is displayed above the form. */
        })
      }
      onChange={(event) => {
        const form = event.currentTarget;
        if (hasInvalidScoreNumber(form)) {
          onInvalidNumber();
          return;
        }
        void save(read(form)).catch(() => {
          /* The draft error is displayed above the form. */
        });
      }}
    >
      <label className="total-score-field">
        Total strokes
        <input
          aria-describedby="total-score-hint"
          type="number"
          name="reportedGross"
          min={1}
          max={500}
          inputMode="numeric"
          required
          defaultValue={initial.reportedGross ?? ""}
          placeholder="–"
        />
        <span id="total-score-hint" className="entry-hint">
          Include penalty strokes in your total.
        </span>
      </label>
      <ShortGameFields hole={hole} observation={shortGame?.[key]}>
        <label className="short-game-hole">
          Hole
          <select
            value={hole}
            onChange={(event) => {
              event.stopPropagation();
              const form = event.currentTarget.form;
              if (form && hasInvalidScoreNumber(form)) {
                onInvalidNumber();
                return;
              }
              const selected = Number(event.target.value);
              if (holeNumbers.includes(selected)) setHole(selected);
            }}
          >
            {holeNumbers.map((number) => (
              <option key={number} value={number}>
                Hole {number}
                {shortGame?.[holeKey(number)] ? " · recorded" : ""}
              </option>
            ))}
          </select>
        </label>
      </ShortGameFields>
      <details className="quick-stats">
        <summary>
          Add round stats <span>Optional</span>
          <ChevronDown size={17} aria-hidden="true" />
        </summary>
        <div className="quick-stat-fields">
          {countFields.map((field) => (
            <fieldset key={field.count}>
              <legend>{field.name}</legend>
              <div>
                <label>
                  {field.countLabel}
                  <input
                    type="number"
                    name={field.count}
                    min={0}
                    max={500}
                    inputMode="numeric"
                    defaultValue={initial.counts[field.count] ?? ""}
                  />
                </label>
                <label>
                  {field.coverageLabel}
                  <input
                    type="number"
                    name={field.coverage}
                    min={0}
                    max={draft.courseSnapshot.length}
                    inputMode="numeric"
                    defaultValue={initial.counts[field.coverage] ?? ""}
                  />
                </label>
              </div>
            </fieldset>
          ))}
        </div>
      </details>
      {error && (
        <p className="identity-error" role="alert">
          {error}
        </p>
      )}
      <button className="button button-primary entry-continue" disabled={busy}>
        {busy ? "Saving…" : "Review round"}
      </button>
    </form>
  );
}
