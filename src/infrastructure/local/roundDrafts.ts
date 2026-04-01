import Dexie, { liveQuery } from "dexie";
import type { DexieOptions, Table } from "dexie";
import {
  canReviewOfficialDraft,
  legacyDraftSchema,
  roundDraftSchema,
  validateDraftSubmission,
} from "../../domain/golf/draft";
import type { OfficialRound } from "../../domain/golf/round";
import type {
  NewOfficialDraft,
  NewRoundDraft,
  RoundDraft,
  RoundDraftContent,
} from "../../domain/golf/draft";
import {
  documentIdSchema,
  officialRoundIdSchema,
  practiceIdSchema,
} from "../../domain/golf/values";

const draftDatabaseName = "redhawks-golf-local";
const draftKeys = "[teamId+uid+roundId],[teamId+uid],syncState,updatedAt";
const updateOrder = "[teamId+uid+updatedAt]";
const draftPageSize = 25;
const syncLeaseMs = 45_000;
type DraftKey = [teamId: string, uid: string, roundId: string];

export function nextDraftAttempt(draft: RoundDraft): number | null {
  if (draft.syncState === "pending") return 0;
  const lastAttempt = draft.lastAttemptAt ?? draft.updatedAt;
  if (draft.syncState === "syncing") return lastAttempt + syncLeaseMs;
  if (draft.syncState === "failedRetryable") {
    const delay = 1_000 * 2 ** Math.min(5, Math.max(0, draft.attemptCount - 1));
    return lastAttempt + Math.min(30_000, delay);
  }
  return null;
}

export class DraftRepositoryError extends Error {
  constructor(
    readonly code: "invalid" | "conflict" | "quota" | "storage",
    message: string,
    cause?: unknown,
  ) {
    super(message, { cause });
    this.name = "DraftRepositoryError";
  }
}

export function createDraftDatabase(
  name = draftDatabaseName,
  options?: DexieOptions,
) {
  const db = new Dexie(name, options);
  db.version(1).stores({ roundDrafts: draftKeys });
  db.version(2)
    .stores({ roundDrafts: draftKeys + "," + updateOrder })
    .upgrade(async (transaction) => {
      await transaction
        .table<unknown, DraftKey>("roundDrafts")
        .toCollection()
        .modify((stored, entry) => {
          const previous = legacyDraftSchema.parse(stored);
          entry.value = roundDraftSchema.parse({
            ...previous,
            draftSchemaVersion: 2,
            draftRevision: 0,
          });
        });
    });
  return db;
}

async function accessDrafts<T>(operation: () => Promise<T>) {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof DraftRepositoryError) throw error;
    if (error instanceof Error && error.name === "QuotaExceededError") {
      throw new DraftRepositoryError(
        "quota",
        "This device is out of space for the draft. Free up space and try again.",
        error,
      );
    }
    if (error instanceof Error && error.name === "ConstraintError") {
      throw new DraftRepositoryError(
        "conflict",
        "A draft with this round ID already exists.",
        error,
      );
    }
    throw new DraftRepositoryError(
      "storage",
      "Draft storage couldn’t complete the operation. Try again.",
      error,
    );
  }
}

export function createRoundDraftRepository(
  db: Dexie,
  scope: { teamId: string; uid: string },
  now: () => number = Date.now,
) {
  const teamId = documentIdSchema.parse(scope.teamId);
  const uid = documentIdSchema.parse(scope.uid);
  const table: Table<RoundDraft, DraftKey> = db.table("roundDrafts");
  const keyFor = (roundId: string): DraftKey => [
    teamId,
    uid,
    roundId.startsWith("p_")
      ? practiceIdSchema.parse(roundId)
      : officialRoundIdSchema.parse(roundId),
  ];
  const ownedByUpdateTime = () =>
    table
      .where(updateOrder)
      .between(
        [teamId, uid, Dexie.minKey],
        [teamId, uid, Dexie.maxKey],
        true,
        true,
      );

  function read(raw: unknown) {
    const parsed = roundDraftSchema.safeParse(raw);
    if (
      !parsed.success ||
      parsed.data.teamId !== teamId ||
      parsed.data.uid !== uid
    ) {
      throw new DraftRepositoryError(
        "invalid",
        "The saved draft could not be validated.",
      );
    }
    return parsed.data;
  }

  async function editing(roundId: string, revision: number) {
    const stored = await table.get(keyFor(roundId));
    if (!stored)
      throw new DraftRepositoryError("conflict", "This draft is unavailable.");
    const draft = read(stored);
    if (draft.syncState !== "editing" || draft.draftRevision !== revision) {
      throw new DraftRepositoryError(
        "conflict",
        "This draft changed. Reopen it before editing.",
      );
    }
    return draft;
  }

  async function writeRevision(
    draft: RoundDraft,
    changes: Partial<RoundDraft>,
  ) {
    const updated = read({
      ...draft,
      ...changes,
      draftRevision: draft.draftRevision + 1,
      updatedAt: Math.max(now(), draft.updatedAt),
    });
    await table.put(updated);
    return updated;
  }

  async function matchingSync(roundId: string, revision: number) {
    const stored = await table.get(keyFor(roundId));
    if (!stored) return null;
    const draft = read(stored);
    return draft.syncState === "syncing" && draft.draftRevision === revision
      ? draft
      : null;
  }

  return {
    create(setup: NewRoundDraft | NewOfficialDraft) {
      return accessDrafts(async () => {
        const timestamp = now();
        const draft = read({
          kind: "practice",
          ...setup,
          teamId,
          uid,
          draftSchemaVersion: 2,
          draftRevision: 0,
          createdAt: timestamp,
          updatedAt: timestamp,
          syncState: "editing",
          operationId: null,
          frozenSubmission: null,
          lastErrorCode: null,
          attemptCount: 0,
          lastAttemptAt: null,
        });
        await table.add(draft);
        return draft;
      });
    },
    get(roundId: string) {
      return accessDrafts(async () => {
        const stored = await table.get(keyFor(roundId));
        return stored === undefined ? null : read(stored);
      });
    },
    hasSavedDraft() {
      return accessDrafts(async () => {
        const stored = await ownedByUpdateTime()
          .filter((draft) => draft.syncState !== "synced")
          .first();
        if (!stored) return false;
        read(stored);
        return true;
      });
    },
    discardSavedDrafts() {
      return accessDrafts(() =>
        table.where("[teamId+uid]").equals([teamId, uid]).delete(),
      );
    },
    list() {
      return accessDrafts(async () => {
        const rows = await ownedByUpdateTime()
          .reverse()
          .limit(draftPageSize)
          .toArray();
        return rows.map(read);
      });
    },
    observeSyncQueue(
      receive: (queue: RoundDraft[]) => void,
      unavailable: () => void,
    ) {
      const queue = liveQuery(() =>
        accessDrafts(async () => {
          const rows = await ownedByUpdateTime()
            .filter((draft) => nextDraftAttempt(draft) !== null)
            .limit(draftPageSize)
            .toArray();
          return rows.map(read);
        }),
      );
      const subscription = queue.subscribe({
        next: receive,
        error: unavailable,
      });
      return () => subscription.unsubscribe();
    },
    saveEdits(roundId: string, revision: number, content: RoundDraftContent) {
      return accessDrafts(() =>
        db.transaction("rw", table, async () => {
          const draft = await editing(roundId, revision);
          const { mode, playedOn, courseSnapshot, draftDetail } = content;
          if (draft.kind !== "practice") {
            return writeRevision(draft, { mode, draftDetail });
          }
          return writeRevision(draft, {
            mode,
            playedOn,
            courseSnapshot,
            draftDetail,
          });
        }),
      );
    },
    freeze(roundId: string, revision: number, operationId: string) {
      return accessDrafts(() =>
        db.transaction("rw", table, async () => {
          const draft = await editing(roundId, revision);
          const submission = validateDraftSubmission(draft);
          if (!submission.success)
            throw new DraftRepositoryError(
              "invalid",
              "Review the score and any stats before saving this round.",
            );
          return writeRevision(draft, {
            syncState: "pending",
            operationId,
            frozenSubmission: submission.data,
          });
        }),
      );
    },
    startSync(roundId: string, revision: number, immediate = false) {
      return accessDrafts(() =>
        db.transaction("rw", table, async () => {
          const stored = await table.get(keyFor(roundId));
          if (!stored) return null;
          const draft = read(stored);
          const due = nextDraftAttempt(draft);
          const nowForDraft = now();
          const manualRetry =
            immediate && draft.syncState === "failedRetryable";
          if (
            draft.draftRevision !== revision ||
            due === null ||
            (due > nowForDraft && !manualRetry)
          )
            return null;
          return writeRevision(draft, {
            syncState: "syncing",
            attemptCount: draft.attemptCount + 1,
            lastAttemptAt: Math.max(nowForDraft, draft.updatedAt),
            lastErrorCode: null,
          });
        }),
      );
    },
    finishSync(roundId: string, revision: number) {
      return accessDrafts(() =>
        db.transaction("rw", table, async () => {
          const draft = await matchingSync(roundId, revision);
          if (!draft) return false;
          await table.delete(keyFor(roundId));
          return true;
        }),
      );
    },
    pauseSync(roundId: string, revision: number) {
      return accessDrafts(() =>
        db.transaction("rw", table, async () => {
          const draft = await matchingSync(roundId, revision);
          return draft
            ? writeRevision(draft, {
                syncState: "pending",
                attemptCount: Math.max(0, draft.attemptCount - 1),
              })
            : null;
        }),
      );
    },
    recordSyncFailure(
      roundId: string,
      revision: number,
      state: "failedRetryable" | "blocked" | "conflict",
      code: string,
    ) {
      return accessDrafts(() =>
        db.transaction("rw", table, async () => {
          const draft = await matchingSync(roundId, revision);
          return draft
            ? writeRevision(draft, { syncState: state, lastErrorCode: code })
            : null;
        }),
      );
    },
    reopenOfficialReview(
      roundId: string,
      revision: number,
      slot: OfficialRound,
    ) {
      return accessDrafts(() =>
        db.transaction("rw", table, async () => {
          const stored = await table.get(keyFor(roundId));
          const draft = stored ? read(stored) : null;
          if (
            !draft ||
            draft.draftRevision !== revision ||
            !canReviewOfficialDraft(draft, slot)
          ) {
            throw new DraftRepositoryError(
              "conflict",
              "This scorecard or its setup changed. Reopen the round before editing.",
            );
          }
          return writeRevision(draft, {
            baseResultRevision: slot.resultRevision,
            syncState: "editing",
            operationId: null,
            frozenSubmission: null,
            lastErrorCode: null,
            attemptCount: 0,
            lastAttemptAt: null,
          });
        }),
      );
    },
    discard(roundId: string, revision: number) {
      return accessDrafts(() =>
        db.transaction("rw", table, async () => {
          const stored = await table.get(keyFor(roundId));
          if (!stored) return;
          const current = read(stored);
          if (
            current.draftRevision !== revision ||
            (current.syncState !== "editing" &&
              current.syncState !== "conflict")
          ) {
            throw new DraftRepositoryError(
              "conflict",
              "This draft changed. Reopen it before discarding it.",
            );
          }
          await table.delete(keyFor(roundId));
        }),
      );
    },
  };
}
