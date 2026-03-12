import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { GolfRepositoryError } from "../../application/golf/repositories";
import type {
  OfficialRoundRepository,
  PracticeRepository,
} from "../../application/golf/repositories";
import type { RoundDraft } from "../../domain/golf/draft";
import { nextDraftAttempt } from "../../infrastructure/local/roundDrafts";
import type { PracticeDrafts } from "./practiceDrafts";
import {
  officialRoundKey,
  practiceDraftKey,
  practiceRoundKey,
} from "./practiceQueryKeys";

function syncError(error: unknown) {
  if (error instanceof GolfRepositoryError) {
    return {
      state: error.code === "conflict" ? "conflict" : "blocked",
      code: error.code,
    } as const;
  }
  const code =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
      ? error.code
      : "unknown";
  return {
    state: [
      "unavailable",
      "deadline-exceeded",
      "aborted",
      "cancelled",
      "unknown",
    ].includes(code)
      ? "failedRetryable"
      : "blocked",
    code: code.slice(0, 80).trim() || "unknown",
  } as const;
}

function foregroundOnline() {
  return navigator.onLine && document.visibilityState === "visible";
}

export function useRoundSync(
  uid: string,
  drafts: PracticeDrafts,
  practice: PracticeRepository,
  official: OfficialRoundRepository,
  enabled: boolean,
) {
  const client = useQueryClient();
  const verifiedAccess = useRef(false);
  useLayoutEffect(() => {
    verifiedAccess.current = enabled;
    return () => {
      verifiedAccess.current = false;
    };
  }, [enabled, uid]);

  const retry = useCallback(
    async (draft: RoundDraft, immediate = false) => {
      if (!verifiedAccess.current || !foregroundOnline()) return;
      const claimed = await drafts.startSync(
        draft.roundId,
        draft.draftRevision,
        immediate,
      );
      if (!claimed?.frozenSubmission) {
        void client.invalidateQueries({ queryKey: practiceDraftKey(uid) });
        return;
      }
      try {
        if (!verifiedAccess.current || !foregroundOnline()) {
          await drafts.pauseSync(claimed.roundId, claimed.draftRevision);
          return;
        }
        client.setQueryData(
          [...practiceDraftKey(uid), claimed.roundId],
          claimed,
        );
        try {
          if (claimed.kind === "practice") {
            await practice.savePractice(uid, claimed.frozenSubmission);
          } else {
            await official.saveDetail(uid, claimed.frozenSubmission);
          }
        } catch (error) {
          const failure = syncError(error);
          await drafts.recordSyncFailure(
            claimed.roundId,
            claimed.draftRevision,
            failure.state,
            failure.code,
          );
          return;
        }
        const key =
          claimed.kind === "practice"
            ? practiceRoundKey(uid)
            : officialRoundKey(uid);
        void client.invalidateQueries({ queryKey: key });
        await drafts.finishSync(claimed.roundId, claimed.draftRevision);
      } finally {
        void client.invalidateQueries({ queryKey: practiceDraftKey(uid) });
      }
    },
    [client, drafts, official, practice, uid],
  );

  useEffect(() => {
    if (!enabled) return;
    let timer: number | undefined;
    let queue: RoundDraft[] = [];
    function schedule() {
      window.clearTimeout(timer);
      if (!foregroundOnline()) return;
      const oldest = queue
        .flatMap((draft) => {
          const due = nextDraftAttempt(draft);
          return due === null ? [] : [{ draft, due }];
        })
        .sort((left, right) => left.due - right.due)[0];
      if (!oldest) return;
      timer = window.setTimeout(
        () => {
          void retry(oldest.draft).catch(() => {
            // A storage failure is surfaced by the draft query and stops this attempt.
            void client.invalidateQueries({ queryKey: practiceDraftKey(uid) });
          });
        },
        Math.min(45_000, Math.max(250, oldest.due - Date.now())),
      );
    }
    const stop = drafts.observeSyncQueue(
      (pending) => {
        const changed =
          pending.length !== queue.length ||
          pending.some(
            (draft, index) =>
              draft.roundId !== queue[index]?.roundId ||
              draft.draftRevision !== queue[index]?.draftRevision,
          );
        queue = pending;
        if (changed)
          void client.invalidateQueries({ queryKey: practiceDraftKey(uid) });
        schedule();
      },
      () => {
        queue = [];
        schedule();
        void client.invalidateQueries({ queryKey: practiceDraftKey(uid) });
      },
    );
    window.addEventListener("online", schedule);
    document.addEventListener("visibilitychange", schedule);
    return () => {
      stop();
      window.clearTimeout(timer);
      window.removeEventListener("online", schedule);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [client, drafts, enabled, retry, uid]);

  return retry;
}
