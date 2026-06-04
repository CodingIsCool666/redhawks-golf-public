import { z } from "zod";
import { courseSnapshotSchema } from "./course";
import {
  draftHoleSchema,
  grossScoreSchema,
  officialDetailSubmissionSchema,
  practiceSubmissionSchema,
  quickCountsSchema,
  shortGameMatchesHoles,
  shortGameSchema,
} from "./round";
import type { OfficialRound, PracticeDetail } from "./round";
import {
  documentIdSchema,
  holeKey,
  holeKeySchema,
  instantSchema,
  localDateSchema,
  officialRoundIdSchema,
  practiceIdSchema,
  sameGolfPayload,
  trimmedText,
} from "./values";

const draftDetailSchema = z.discriminatedUnion("mode", [
  z.strictObject({
    mode: z.literal("quick"),
    reportedGross: grossScoreSchema.nullable(),
    counts: quickCountsSchema,
    shortGame: shortGameSchema.optional(),
  }),
  z.strictObject({
    mode: z.literal("detailed"),
    holes: z.partialRecord(holeKeySchema, draftHoleSchema),
    shortGame: shortGameSchema.optional(),
  }),
]);

const common = {
  teamId: documentIdSchema,
  uid: documentIdSchema,
  seasonId: documentIdSchema,
  mode: z.enum(["quick", "detailed"]),
  playedOn: localDateSchema,
  courseSnapshot: courseSnapshotSchema,
  draftDetail: draftDetailSchema,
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
  lastErrorCode: trimmedText(80).nullable(),
  attemptCount: z.int().nonnegative(),
  lastAttemptAt: instantSchema.nullable(),
};

const practiceDraft = z.strictObject({
  ...common,
  roundId: practiceIdSchema,
  kind: z.literal("practice"),
  baseResultRevision: z.int().positive().nullable(),
  baseDetailRevision: z.int().positive().nullable(),
  frozenSubmission: practiceSubmissionSchema.nullable(),
});

const officialDraft = z.strictObject({
  ...common,
  roundId: officialRoundIdSchema,
  kind: z.enum(["tournament", "qualifier"]),
  baseResultRevision: z.int().nonnegative(),
  baseDetailRevision: z.int().nonnegative(),
  frozenSubmission: officialDetailSubmissionSchema.nullable(),
});

type DraftData = z.infer<typeof practiceDraft> | z.infer<typeof officialDraft>;

function consistentDraft(draft: DraftData) {
  if (
    draft.draftDetail.mode !== draft.mode ||
    !shortGameMatchesHoles(
      draft.draftDetail.shortGame,
      draft.courseSnapshot.holeNumbers,
    ) ||
    (draft.kind === "practice"
      ? draft.baseResultRevision !== draft.baseDetailRevision
      : draft.courseSnapshot.teeId === null) ||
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
  const expected = validateDraftSubmission(draft);
  return (
    draft.operationId !== null &&
    frozen !== null &&
    expected.success &&
    sameGolfPayload(frozen, expected.data)
  );
}

export const legacyDraftSchema = practiceDraft
  .extend({ draftSchemaVersion: z.literal(1) })
  .refine(consistentDraft);
const draftVersion = {
  draftSchemaVersion: z.literal(2),
  draftRevision: z.int().nonnegative(),
};
export const roundDraftSchema = z
  .discriminatedUnion("kind", [
    practiceDraft.extend(draftVersion),
    officialDraft.extend(draftVersion),
  ])
  .refine(consistentDraft);

export type RoundDraft = z.infer<typeof roundDraftSchema>;
export type RoundDraftContent = Pick<
  RoundDraft,
  "mode" | "playedOn" | "courseSnapshot" | "draftDetail"
>;
export type NewRoundDraft = RoundDraftContent &
  Pick<
    Extract<RoundDraft, { kind: "practice" }>,
    "seasonId" | "roundId" | "baseResultRevision" | "baseDetailRevision"
  >;
export type NewOfficialDraft = RoundDraftContent &
  Pick<
    Exclude<RoundDraft, { kind: "practice" }>,
    | "kind"
    | "seasonId"
    | "roundId"
    | "baseResultRevision"
    | "baseDetailRevision"
  >;

export function editScorecard(
  detail: PracticeDetail,
): RoundDraftContent["draftDetail"] {
  return detail.mode === "quick"
    ? detail
    : {
        mode: "detailed",
        holes: detail.holes,
        ...(detail.shortGame ? { shortGame: detail.shortGame } : {}),
      };
}

export function canReviewOfficialDraft(draft: RoundDraft, slot: OfficialRound) {
  return (
    draft.syncState === "conflict" &&
    draft.kind === slot.kind &&
    draft.roundId === slot.id &&
    draft.uid === slot.playerId &&
    draft.seasonId === slot.seasonId &&
    draft.playedOn === slot.playedOn &&
    sameGolfPayload(draft.courseSnapshot, slot.courseSnapshot) &&
    slot.supplemental.status !== "invalid" &&
    draft.baseDetailRevision === slot.supplemental.detailRevision &&
    draft.baseResultRevision !== slot.resultRevision
  );
}

export function validateDraftSubmission(draft: DraftData) {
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
  const schema =
    draft.kind === "practice"
      ? practiceSubmissionSchema
      : officialDetailSubmissionSchema;
  return schema.safeParse({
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
