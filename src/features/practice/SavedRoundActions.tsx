import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useDraftUpdateGuard } from "../../app/draftUpdateGuard";
import { GolfRepositoryError } from "../../application/golf/repositories";
import type { PracticeRepository } from "../../application/golf/repositories";
import type { PracticeRound } from "../../domain/golf/round";
import { DraftRepositoryError } from "../../infrastructure/local/roundDrafts";
import type { PracticeDrafts } from "./practiceDrafts";
import { practiceDraftKey, practiceRoundKey } from "./practiceQueryKeys";

export function SavedRoundActions({
  round,
  uid,
  drafts,
  rounds,
}: {
  round: PracticeRound;
  uid: string;
  drafts: PracticeDrafts;
  rounds: PracticeRepository;
}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useDraftUpdateGuard(busy && !confirm);

  async function edit() {
    setBusy(true);
    setError("");
    try {
      const detail =
        round.detail.mode === "detailed"
          ? ({ mode: "detailed", holes: round.detail.holes } as const)
          : round.detail;
      const draft =
        (await drafts.get(round.id)) ??
        (await drafts.create({
          roundId: round.id,
          seasonId: round.seasonId,
          courseSnapshot: round.courseSnapshot,
          playedOn: round.playedOn,
          mode: detail.mode,
          draftDetail: detail,
          baseResultRevision: round.resultRevision,
          baseDetailRevision: round.detailRevision,
        }));
      client.setQueryData([...practiceDraftKey(uid), round.id], draft);
      void client.invalidateQueries({
        queryKey: practiceDraftKey(uid),
        exact: true,
      });
    } catch (failure) {
      setError(
        failure instanceof DraftRepositoryError
          ? failure.message
          : "A draft couldn’t be started on this device.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await rounds.removePractice(
        uid,
        round.id,
        round.seasonId,
        round.resultRevision,
        round.detailRevision,
      );
      void client.invalidateQueries({ queryKey: practiceRoundKey(uid) });
      void navigate("/player/rounds", { replace: true });
    } catch (failure) {
      setError(
        failure instanceof GolfRepositoryError
          ? failure.message
          : "The round couldn’t be removed. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="saved-round-actions">
      {confirm ? (
        <section
          className="remove-confirmation"
          aria-labelledby="remove-round-title"
        >
          <h2 id="remove-round-title">Delete this practice round?</h2>
          <p>
            The score and stats will be removed from your history and the team’s
            records.
          </p>
          <div className="hole-actions">
            <button
              type="button"
              className="button button-secondary"
              disabled={busy}
              onClick={() => setConfirm(false)}
            >
              Keep round
            </button>
            <button
              type="button"
              className="button button-primary"
              disabled={busy}
              onClick={() => void remove()}
            >
              {busy ? "Deleting…" : "Confirm deletion"}
            </button>
          </div>
        </section>
      ) : (
        <div className="hole-actions">
          <button
            type="button"
            className="button button-secondary"
            disabled={busy}
            onClick={() => void edit()}
          >
            {busy ? "Opening draft…" : "Edit score"}
          </button>
          <button
            type="button"
            className="text-link"
            disabled={busy}
            onClick={() => setConfirm(true)}
          >
            Delete round
          </button>
        </div>
      )}
      {error && (
        <p className="identity-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
