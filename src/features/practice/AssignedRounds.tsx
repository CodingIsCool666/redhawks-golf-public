import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Check } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useDraftUpdateGuard } from "../../app/draftUpdateGuard";
import type {
  OfficialRoundRepository,
  PracticeCursor,
} from "../../application/golf/repositories";
import { editScorecard } from "../../domain/golf/draft";
import { canRecordOfficialDetail } from "../../domain/golf/event";
import type { AssignedRound } from "../../domain/golf/event";
import { emptyQuickCounts } from "../../domain/golf/round";
import type { OfficialRound } from "../../domain/golf/round";
import { DraftRepositoryError } from "../../infrastructure/local/roundDrafts";
import type { PracticeDrafts } from "./practiceDrafts";
import { officialRoundKey, practiceDraftKey } from "./practiceQueryKeys";
import { RoundScore } from "./RoundScore";
import { RoundHistoryLink } from "./RoundHistoryLink";
import { GolfDate, ScorecardSummary } from "./ScorecardSummary";

const roundTypes = { tournament: "Tournament", qualifier: "Qualifier" };
const outcomeLabels = {
  pending: "Awaiting coach result",
  completed: "Coach confirmed",
  dns: "Did not start",
  wd: "Withdrawn",
  dq: "Disqualified",
  cancelled: "Cancelled",
};

export function AssignedRounds({
  uid,
  seasonId,
  official,
  kind,
  search,
}: {
  uid: string;
  seasonId: string;
  official: OfficialRoundRepository;
  kind: OfficialRound["kind"] | "all";
  search: string;
}) {
  const slots = useInfiniteQuery({
    queryKey: [...officialRoundKey(uid), "history", seasonId, kind],
    queryFn: ({ pageParam }) =>
      kind === "all"
        ? official.listPlayerSlots(uid, seasonId, pageParam)
        : official.listOfficialRounds(seasonId, kind, uid, pageParam),
    initialPageParam: null as PracticeCursor | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const rows = slots.data?.pages.flatMap((page) => page.records) ?? [];
  const invalid = slots.data?.pages.some((page) => page.invalidCount);
  const empty =
    slots.isSuccess && !invalid && !rows.length && !slots.hasNextPage;
  return (
    <section
      className="practice-drafts"
      aria-labelledby="assigned-rounds-title"
      data-empty={(empty && kind === "all") || undefined}
    >
      <h2
        id="assigned-rounds-title"
        className={empty && kind === "all" ? "sr-only" : undefined}
      >
        Assigned rounds
      </h2>
      {slots.isPending && (
        <p className="entry-hint" role="status">
          Loading assigned rounds…
        </p>
      )}
      {slots.isError && !slots.isFetchNextPageError && (
        <p role="alert">
          Assigned rounds couldn’t be loaded.{" "}
          <button
            className="text-link"
            type="button"
            onClick={() => void slots.refetch()}
          >
            Try again
          </button>
        </p>
      )}
      {invalid && (
        <p className="entry-hint" role="alert">
          Some assigned rounds couldn’t be read.
        </p>
      )}
      {empty && (
        <p className="entry-hint">
          {kind === "all"
            ? "No assigned rounds this season."
            : "No " + kind + " rounds assigned this season."}
        </p>
      )}
      {rows.length > 0 && (
        <ul className="practice-list saved-round-list">
          {rows.map((slot) => (
            <li key={slot.id}>
              <Link
                className="draft-row"
                to={"/player/rounds/" + slot.id + search}
              >
                <div>
                  <strong>{slot.courseSnapshot.courseName}</strong>
                  <span>
                    <GolfDate value={slot.playedOn} /> ·{" "}
                    {slot.courseSnapshot.length} holes
                  </span>
                  <span>
                    {roundTypes[slot.kind]} ·{" "}
                    {outcomeLabels[slot.result.outcome]}
                  </span>
                </div>
                {slot.result.grossScore !== null && (
                  <RoundScore
                    gross={slot.result.grossScore}
                    par={slot.courseSnapshot.parTotal}
                  />
                )}
                <ChevronRight
                  className="row-chevron"
                  size={18}
                  aria-hidden="true"
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {slots.hasNextPage && (
        <button
          className="button button-secondary"
          type="button"
          disabled={slots.isFetching}
          onClick={() => void slots.fetchNextPage()}
        >
          {slots.isFetchingNextPage
            ? "Loading rounds…"
            : slots.isFetchNextPageError
              ? "Retry loading rounds"
              : "Load earlier assigned rounds"}
        </button>
      )}
    </section>
  );
}

export function OfficialResultSummary({
  slot,
  cancelled,
}: {
  slot: OfficialRound;
  cancelled?: boolean;
}) {
  return (
    <section className="official-result-summary" aria-label="Official result">
      <p className="practice-overline">Official result</p>
      {slot.result.grossScore === null ? (
        <strong>
          {cancelled ? "Cancelled" : outcomeLabels[slot.result.outcome]}
        </strong>
      ) : (
        <div className="official-result-value">
          <strong>{slot.result.grossScore}</strong>
          <span>
            {cancelled ? "Cancelled round" : outcomeLabels[slot.result.outcome]}
          </span>
        </div>
      )}
    </section>
  );
}

export function AssignedScorecard({
  assigned,
  uid,
  drafts,
  seasonId,
  today,
}: {
  assigned: AssignedRound;
  uid: string;
  drafts: PracticeDrafts;
  seasonId: string | null;
  today: string | null;
}) {
  const client = useQueryClient();
  const { slot, event, eventRound } = assigned;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useDraftUpdateGuard(busy);
  const part = slot.supplemental;
  const card =
    part.status !== "invalid" && part.detail.mode !== "none"
      ? part.detail
      : null;
  const canEdit =
    today !== null &&
    canRecordOfficialDetail(assigned, seasonId, today) &&
    part.detailRevision !== null;

  async function edit(mode: "quick" | "detailed") {
    if (!canEdit || busy) return;
    setBusy(true);
    setError("");
    const detail = card
      ? editScorecard(card)
      : mode === "quick"
        ? { mode, reportedGross: null, counts: emptyQuickCounts }
        : { mode, holes: {} };
    try {
      const draft =
        (await drafts.get(slot.id)) ??
        (await drafts.create({
          kind: slot.kind,
          roundId: slot.id,
          seasonId: slot.seasonId,
          courseSnapshot: slot.courseSnapshot,
          playedOn: slot.playedOn,
          mode: detail.mode,
          draftDetail: detail,
          baseResultRevision: slot.resultRevision,
          baseDetailRevision: part.detailRevision,
        }));
      client.setQueryData([...practiceDraftKey(uid), slot.id], draft);
      void client.invalidateQueries({
        queryKey: practiceDraftKey(uid),
        exact: true,
      });
    } catch (failure) {
      setError(
        failure instanceof DraftRepositoryError
          ? failure.message
          : "The scorecard draft couldn’t be opened on this device.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="entry-shell" aria-labelledby="assigned-scorecard-title">
      <RoundHistoryLink />
      <header className="entry-heading">
        <p className="practice-overline">
          {roundTypes[slot.kind]} · Round {slot.eventSequence}
        </p>
        <h1 id="assigned-scorecard-title">{event.name}</h1>
        <p className="entry-hint">
          {slot.courseSnapshot.courseName} · {slot.courseSnapshot.teeLabel} ·{" "}
          {slot.courseSnapshot.length} holes
        </p>
        <p className="entry-hint">
          <GolfDate value={slot.playedOn} />
        </p>
      </header>
      <OfficialResultSummary
        slot={slot}
        cancelled={
          event.status === "cancelled" || eventRound.status === "cancelled"
        }
      />
      {card && (
        <>
          <p
            className="entry-save-status"
            data-save-state="saved"
            role="status"
          >
            <Check size={16} aria-hidden="true" /> Scorecard saved to the team
          </p>
          <h2 className="scorecard-review-title">Your scorecard</h2>
          {part.status === "mismatch" && (
            <p className="entry-hint official-score-note" role="status">
              Your scorecard and the coach-confirmed total differ. Your coach
              can review both.
            </p>
          )}
          <ScorecardSummary detail={card} course={slot.courseSnapshot} />
        </>
      )}
      {part.status === "invalid" && (
        <p className="identity-error" role="alert">
          {canEdit
            ? "Enter a fresh scorecard using the current played setup."
            : "This scorecard needs coach review."}
        </p>
      )}
      {canEdit ? (
        <div className="hole-actions">
          <button
            className="button button-primary"
            type="button"
            disabled={busy}
            onClick={() => void edit(card?.mode ?? "quick")}
          >
            {busy
              ? "Opening draft…"
              : card
                ? "Edit my scorecard"
                : "Log my scorecard"}
          </button>
          {!card && (
            <button
              className="text-link"
              type="button"
              disabled={busy}
              onClick={() => void edit("detailed")}
            >
              Enter hole by hole
            </button>
          )}
        </div>
      ) : (
        part.status !== "invalid" && (
          <p className="entry-hint">
            {today !== null && slot.playedOn > today
              ? "You can log your scorecard after playing this round."
              : "This scorecard is read-only."}
          </p>
        )
      )}
      {error && (
        <p className="identity-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
