import { z } from "zod";
import { assignmentIdSchema } from "./drillAssignment";
import {
  documentAuditFields,
  documentIdSchema,
  golfUuidSchema,
  localDateSchema,
  trimmedText,
} from "./values";

export const drillResultIdSchema = golfUuidSchema;

const source = {
  seasonId: documentIdSchema,
  drillId: documentIdSchema,
  versionId: documentIdSchema,
  assignmentId: assignmentIdSchema.nullable(),
};

export const drillResultSourceSchema = z.strictObject(source);
const notes = z
  .string()
  .min(1)
  .max(500)
  .refine((value) => value === value.trim())
  .nullable();
export const drillResultInputSchema = z.strictObject({
  performedOn: localDateSchema,
  score: z.int().nonnegative(),
  notes,
});

const resultIdentity = {
  ...documentAuditFields,
  playerId: documentIdSchema,
  revision: z.int().positive(),
};

const activeResult = {
  ...resultIdentity,
  ...source,
  recordState: z.literal("active"),
  drillTitle: trimmedText(120),
  performedOn: localDateSchema,
  notes,
};

const successes = {
  measurementType: z.literal("successCount"),
  attempts: z.int().positive(),
  successes: z.int().nonnegative(),
  strokes: z.null(),
};
const strokes = {
  measurementType: z.literal("strokeCount"),
  attempts: z.null(),
  successes: z.null(),
  strokes: z.int().positive(),
};

export const drillResultSchema = z
  .discriminatedUnion("measurementType", [
    z.strictObject({ ...activeResult, ...successes }),
    z.strictObject({ ...activeResult, ...strokes }),
  ])
  .refine(
    (value) =>
      value.measurementType === "strokeCount" ||
      value.successes <= value.attempts,
    {
      path: ["successes"],
      message: "Successes cannot exceed the number of attempts.",
    },
  )
  .refine((value) => value.createdBy === value.playerId);

const removedResult = z
  .strictObject({
    ...resultIdentity,
    seasonId: documentIdSchema,
    recordState: z.literal("deleted"),
  })
  .refine((value) => value.createdBy === value.playerId);

export const drillResultRecordSchema = z.union([
  drillResultSchema,
  removedResult,
]);
const measurementSchema = z
  .discriminatedUnion("measurementType", [
    z.strictObject(successes),
    z.strictObject(strokes),
  ])
  .refine(
    (value) =>
      value.measurementType === "strokeCount" ||
      value.successes <= value.attempts,
  );

export type DrillResult = z.infer<typeof drillResultSchema> & { id: string };
export type DrillResultRecord = z.infer<typeof drillResultRecordSchema> & {
  id: string;
};
export type DrillResultSource = z.infer<typeof drillResultSourceSchema>;
export type DrillResultInput = z.infer<typeof drillResultInputSchema>;

export function measureDrillResult(
  measurementType: DrillResult["measurementType"],
  attempts: number | null,
  score: number,
) {
  return measurementSchema.safeParse({
    measurementType,
    attempts,
    successes: measurementType === "successCount" ? score : null,
    strokes: measurementType === "strokeCount" ? score : null,
  });
}
