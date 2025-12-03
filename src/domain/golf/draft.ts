import { z } from "zod";
import { courseSnapshotSchema } from "./course";
import {
  draftHoleSchema,
  grossScoreSchema,
  practiceSubmissionSchema,
  quickCountsSchema,
} from "./round";
import {
  documentIdSchema,
  holeKey,
  holeKeySchema,
  instantSchema,
  localDateSchema,
  practiceIdSchema,
  trimmedText,
} from "./values";

const draftDetailSchema = z.discriminatedUnion("mode", [
  z.strictObject({
    mode: z.literal("quick"),
    reportedGross: grossScoreSchema.nullable(),
    counts: quickCountsSchema,
  }),
  z.strictObject({
    mode: z.literal("detailed"),
    holes: z.partialRecord(holeKeySchema, draftHoleSchema),
  }),
]);

const common = {
  teamId: documentIdSchema,
  uid: documentIdSchema,
  seasonId: documentIdSchema,
  roundId: practiceIdSchema,
  kind: z.literal("practice"),
  mode: z.enum(["quick", "detailed"]),
  playedOn: localDateSchema,
  courseSnapshot: courseSnapshotSchema,
  draftDetail: draftDetailSchema,
  baseResultRevision: z.int().positive().nullable(),
  baseDetailRevision: z.int().positive().nullable(),
  createdAt: instantSchema,
  updatedAt: instantSchema,
  syncState: z.enum([
    "editing",
    "pending",
    "syncing",
    "synced",
    "failedRetryable",
    "blocked",
    "conflict",
  ]),
  operationId: documentIdSchema.nullable(),
  frozenSubmission: practiceSubmissionSchema.nullable(),
  lastErrorCode: trimmedText(80).nullable(),
  attemptCount: z.int().nonnegative(),
  lastAttemptAt: instantSchema.nullable(),
};
function consistentDraft(draft: z.infer<z.ZodObject<typeof common>>) {
  if (
    draft.draftDetail.mode !== draft.mode ||
    draft.baseResultRevision !== draft.baseDetailRevision ||
    draft.updatedAt < draft.createdAt
  )
    return false;
  if (draft.draftDetail.mode === "detailed") {
    const holes = draft.courseSnapshot.holeNumbers.map(holeKey);
    if (
      !draft.courseSnapshot.pars ||
      Object.keys(draft.draftDetail.holes).some(
        (key) => !holes.some((hole) => hole === key),
      )
    )
      return false;
  }
  const frozen = draft.frozenSubmission;
  if (draft.syncState === "editing")
    return draft.operationId === null && frozen === null;
  return (
    draft.operationId !== null &&
    frozen !== null &&
    frozen.roundId === draft.roundId &&
    frozen.playerId === draft.uid &&
    frozen.seasonId === draft.seasonId &&
    frozen.playedOn === draft.playedOn &&
    frozen.detail.mode === draft.mode &&
    frozen.baseResultRevision === draft.baseResultRevision &&
    frozen.baseDetailRevision === draft.baseDetailRevision
  );
}

export const legacyDraftSchema = z
  .strictObject({ ...common, draftSchemaVersion: z.literal(1) })
  .refine(consistentDraft);
export const roundDraftSchema = z
  .strictObject({
    ...common,
    draftSchemaVersion: z.literal(2),
    draftRevision: z.int().nonnegative(),
  })
  .refine(consistentDraft);

export type RoundDraft = z.infer<typeof roundDraftSchema>;
export type RoundDraftContent = Pick<
  RoundDraft,
  "mode" | "playedOn" | "courseSnapshot" | "draftDetail"
>;
export type NewRoundDraft = RoundDraftContent &
  Pick<
    RoundDraft,
    "seasonId" | "roundId" | "baseResultRevision" | "baseDetailRevision"
  >;

export function validateDraftSubmission(draft: RoundDraft) {
  const detail =
    draft.draftDetail.mode === "quick"
      ? draft.draftDetail
      : {
          ...draft.draftDetail,
          reportedGross: Object.values(draft.draftDetail.holes).reduce(
            (sum, hole) => sum + (hole.strokes ?? 0),
            0,
          ),
        };
  return practiceSubmissionSchema.safeParse({
    roundId: draft.roundId,
    playerId: draft.uid,
    seasonId: draft.seasonId,
    playedOn: draft.playedOn,
    courseSnapshot: draft.courseSnapshot,
    baseResultRevision: draft.baseResultRevision,
    baseDetailRevision: draft.baseDetailRevision,
    detail,
  });
}
