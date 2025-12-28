import { z } from "zod";
import { courseSnapshotSchema } from "./course";
import { eventTeeSelectionSchema } from "./event";
import { coachResultInputSchema, officialResultSchema } from "./round";
import {
  documentAuditFields,
  documentIdSchema,
  instantSchema,
  localDateSchema,
  officialRoundIdSchema,
  sameGolfPayload,
  trimmedText,
} from "./values";

export const officialCorrectionInputSchema = z.strictObject({
  result: coachResultInputSchema,
  playedOn: localDateSchema,
  tee: eventTeeSelectionSchema.nullable(),
  reason: trimmedText(500),
  baseResultRevision: z.int().min(1),
});
export type OfficialCorrectionInput = z.infer<
  typeof officialCorrectionInputSchema
>;

const confirmedResultSchema = officialResultSchema.refine(
  (result) => result.outcome !== "pending",
);

export const officialCorrectionSchema = z
  .strictObject({
    ...documentAuditFields,
    roundId: officialRoundIdSchema,
    resultRevision: z.int().min(2),
    oldResult: confirmedResultSchema,
    newResult: confirmedResultSchema,
    oldSnapshot: courseSnapshotSchema.nullable(),
    newSnapshot: courseSnapshotSchema.nullable(),
    oldPlayedOn: localDateSchema,
    newPlayedOn: localDateSchema,
    reason: trimmedText(500),
    correctedAt: instantSchema,
    correctedBy: documentIdSchema,
  })
  .refine((correction) => {
    const { oldSnapshot, newSnapshot, oldResult, newResult } = correction;
    const snapshotChanged =
      oldSnapshot !== null &&
      newSnapshot !== null &&
      !sameGolfPayload(oldSnapshot, newSnapshot);
    return (
      (snapshotChanged || (oldSnapshot === null && newSnapshot === null)) &&
      (snapshotChanged ||
        correction.oldPlayedOn !== correction.newPlayedOn ||
        oldResult.outcome !== newResult.outcome ||
        oldResult.grossScore !== newResult.grossScore)
    );
  }, "Record the before and after values of a changed result or setup.");
export type OfficialCorrection = z.infer<typeof officialCorrectionSchema> & {
  id: string;
};

export const correctionId = (revision: number) => `r-${revision}`;
