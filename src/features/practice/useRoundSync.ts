import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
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

export function useRoundSync(
  uid: string,
  drafts: PracticeDrafts,
  practice: PracticeRepository,
  official: OfficialRoundRepository,
  enabled: boolean,
) {
  const client = useQueryClient();
  const list = useQuery({
    queryKey: practiceDraftKey(uid),
    queryFn: drafts.list,
    networkMode: "always",
  });

  const retry = useCallback(
    async (draft: RoundDraft, immediate = false) => {
      if (
        !enabled ||
        !navigator.onLine ||
        document.visibilityState !== "visible"
      )
        return;
      const claimed = await drafts.startSync(
        draft.roundId,
        draft.draftRevision,
        immediate,
      );
      if (!claimed?.frozenSubmission) {
        void client.invalidateQueries({ queryKey: practiceDraftKey(uid) });
        return;
      }
      client.setQueryData([...practiceDraftKey(uid), claimed.roundId], claimed);
      try {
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
    [client, drafts, enabled, official, practice, uid],
  );

  useEffect(() => {
    let timer: number | undefined;
    function schedule() {
      window.clearTimeout(timer);
      if (
        !enabled ||
        !navigator.onLine ||
        document.visibilityState !== "visible"
      )
        return;
      const oldest = list.data
        ?.flatMap((draft) => {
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
    schedule();
    window.addEventListener("online", schedule);
    document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", schedule);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [client, enabled, list.data, retry, uid]);

  return retry;
}
