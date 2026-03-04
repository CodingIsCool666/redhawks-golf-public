import { z } from "zod";
import { drillVersionSchema } from "./drill";
import type { DrillVersion } from "./drill";
import {
  documentAuditFields,
  documentIdSchema,
  golfUuidSchema,
  instantSchema,
  localDateSchema,
  trimmedText,
} from "./values";

export const maxAssignmentRecipients = 60;
export const assignmentBatchSize = 3;
export const assignmentIdSchema = golfUuidSchema;
const releaseNumberSchema = z.int().positive();

export const assignmentRecipientsSchema = z
  .array(documentIdSchema)
  .min(1, "Choose at least one player.")
  .max(maxAssignmentRecipients)
  .refine(
    (ids) => new Set(ids).size === ids.length,
    "Choose each player once.",
  );

const settings = {
  requiredSessions: z.int().min(1).max(50),
  targetSuccesses: z.int().nonnegative().nullable(),
  targetStrokes: z.int().positive().nullable(),
  startsOn: localDateSchema,
  dueOn: localDateSchema.nullable(),
};

const terms = {
  ...settings,
  seasonId: documentIdSchema,
  drillId: documentIdSchema,
  versionId: documentIdSchema,
  title: trimmedText(120),
};

function orderedDates(value: { startsOn: string; dueOn: string | null }) {
  return value.dueOn === null || value.startsOn <= value.dueOn;
}

const dateError = {
  path: ["dueOn"],
  message: "The due date must be on or after the start date.",
};

export const assignmentTermsSchema = z
  .strictObject(terms)
  .refine(orderedDates, dateError);

export function matchesAssignmentProtocol(
  value: Pick<
    AssignmentTerms,
    "drillId" | "title" | "targetSuccesses" | "targetStrokes"
  >,
  protocol: DrillVersion,
) {
  return (
    value.drillId === protocol.drillId &&
    value.title === protocol.title &&
    (protocol.measurementType === "successCount"
      ? value.targetStrokes === null &&
        (value.targetSuccesses === null ||
          value.targetSuccesses <= protocol.attemptsRequired)
      : value.targetSuccesses === null)
  );
}

export const assignmentStatusSchema = z.enum(["active", "closed", "cancelled"]);
export const drillAssignmentSchema = z
  .strictObject({
    ...documentAuditFields,
    ...terms,
    status: assignmentStatusSchema,
    releaseNumber: releaseNumberSchema,
    protocol: drillVersionSchema,
  })
  .refine(orderedDates, dateError)
  .refine((value) => matchesAssignmentProtocol(value, value.protocol), {
    path: ["protocol"],
    message: "The assignment must match its saved drill protocol.",
  });

export const assignmentMemberSchema = z.strictObject({
  schemaVersion: z.literal(1),
  assignmentId: assignmentIdSchema,
  playerId: documentIdSchema,
  seasonId: documentIdSchema,
  versionId: documentIdSchema,
  assignedAt: instantSchema,
  releaseNumber: releaseNumberSchema,
  status: z.enum(["active", "cancelled"]),
});

export const assignmentPreparationSchema = z
  .strictObject({
    ...documentAuditFields,
    assignmentId: assignmentIdSchema,
    releaseNumber: releaseNumberSchema,
    teamUpdatedAt: instantSchema,
    terms: assignmentTermsSchema,
    playerIds: assignmentRecipientsSchema,
    cursor: z.int().nonnegative(),
    status: z.enum(["preparing", "discarding"]),
  })
  .refine((value) => value.cursor <= value.playerIds.length);

export type AssignmentTerms = z.infer<typeof assignmentTermsSchema>;
export type DrillAssignment = z.infer<typeof drillAssignmentSchema> & {
  id: string;
};
export type AssignmentMember = z.infer<typeof assignmentMemberSchema>;
export type AssignmentPreparation = z.infer<typeof assignmentPreparationSchema>;
export type AssignmentStatus = z.infer<typeof assignmentStatusSchema>;

export function assignmentMemberId(assignmentId: string, playerId: string) {
  return (
    assignmentIdSchema.parse(assignmentId) +
    "_" +
    documentIdSchema.parse(playerId)
  );
}
