import { z } from "zod";
import { courseSnapshotSchema, segmentKeySchema } from "./course";
import {
  documentAuditFields,
  documentIdSchema,
  eventIdSchema,
  instantSchema,
  localDateSchema,
  trimmedText,
} from "./values";

export const eventTypeSchema = z.enum(["tournament", "qualifier"]);
export const eventStatusSchema = z.enum(["open", "closed", "cancelled"]);

const eventInputFields = { name: trimmedText(120), type: eventTypeSchema };
export const eventInputSchema = z.strictObject(eventInputFields);
export const eventSchema = z.strictObject({
  ...documentAuditFields,
  ...eventInputFields,
  seasonId: documentIdSchema,
  format: z.literal("individualStrokePlay"),
  status: eventStatusSchema,
});

const eventRoundSetup = {
  sequence: z.int().min(1).max(999),
  playedOn: localDateSchema,
};

export const eventRoundInputSchema = z.strictObject({
  ...eventRoundSetup,
  tee: z
    .strictObject({
      courseId: documentIdSchema,
      teeId: documentIdSchema,
      teeVersion: z.int().positive(),
      segmentKey: segmentKeySchema,
    })
    .nullable(),
});

export const eventRoundSchema = z.strictObject({
  ...documentAuditFields,
  ...eventRoundSetup,
  eventId: eventIdSchema,
  seasonId: documentIdSchema,
  courseSnapshot: courseSnapshotSchema.refine(
    (snapshot) => snapshot.courseId !== null,
    "Select a course and tee from the team library.",
  ),
  setupLockedAt: instantSchema.nullable(),
  status: eventStatusSchema,
});

export type EventInput = z.infer<typeof eventInputSchema>;
export type EventStatus = z.infer<typeof eventStatusSchema>;
export type EventRoundInput = z.infer<typeof eventRoundInputSchema>;
export type GolfEvent = z.infer<typeof eventSchema> & { id: string };
export type GolfEventRound = z.infer<typeof eventRoundSchema> & { id: string };

export function canChangeEventStatus(current: EventStatus, next: EventStatus) {
  return current !== next && (current === "open" || next === "open");
}
