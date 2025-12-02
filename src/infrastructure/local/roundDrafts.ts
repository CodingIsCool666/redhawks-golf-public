import Dexie from "dexie";
import type { DexieOptions, Table } from "dexie";
import { legacyDraftSchema, roundDraftSchema } from "../../domain/golf/draft";
import type {
  NewRoundDraft,
  RoundDraft,
  RoundDraftContent,
} from "../../domain/golf/draft";
import { documentIdSchema, practiceIdSchema } from "../../domain/golf/values";

const draftDatabaseName = "redhawks-golf-local";
const draftKeys = "[teamId+uid+roundId],[teamId+uid],syncState,updatedAt";
const updateOrder = "[teamId+uid+updatedAt]";
type DraftKey = [teamId: string, uid: string, roundId: string];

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
        "This device has no space left for the draft.",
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
      "Draft storage could not complete the operation.",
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
    practiceIdSchema.parse(roundId),
  ];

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

  return {
    create(setup: NewRoundDraft) {
      return accessDrafts(async () => {
        const timestamp = now();
        const draft = read({
          ...setup,
          teamId,
          uid,
          kind: "practice",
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
    list() {
      return accessDrafts(async () => {
        const rows = await table
          .where(updateOrder)
          .between(
            [teamId, uid, Dexie.minKey],
            [teamId, uid, Dexie.maxKey],
            true,
            true,
          )
          .reverse()
          .limit(25)
          .toArray();
        return rows.map(read);
      });
    },
    saveEdits(roundId: string, revision: number, content: RoundDraftContent) {
      return accessDrafts(() =>
        db.transaction("rw", table, async () => {
          const draft = await editing(roundId, revision);
          const updated = read({
            ...draft,
            ...content,
            draftRevision: revision + 1,
            updatedAt: Math.max(now(), draft.updatedAt),
          });
          await table.put(updated);
          return updated;
        }),
      );
    },
    discard(roundId: string, revision: number) {
      return accessDrafts(() =>
        db.transaction("rw", table, async () => {
          await editing(roundId, revision);
          await table.delete(keyFor(roundId));
        }),
      );
    },
  };
}
