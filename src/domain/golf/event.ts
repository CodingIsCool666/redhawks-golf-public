import { z } from "zod";
import { displayNameSchema } from "../identity/schemas";
import { courseSnapshotSchema, segmentKeySchema } from "./course";
import type { OfficialRound } from "./round";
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
export const maxEventEntries = 60;
export const expectedPlayerIdsSchema = z
  .array(documentIdSchema)
  .min(1)
  .max(maxEventEntries)
  .refine(
    (ids) => new Set(ids).size === ids.length,
    "Choose each player once.",
  );

export const lineupSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    playerIds: expectedPlayerIdsSchema,
    displayNames: z.array(displayNameSchema).min(1).max(maxEventEntries),
    updatedAt: instantSchema,
  })
  .refine((data) => data.playerIds.length === data.displayNames.length);
export type TournamentLineup = z.infer<typeof lineupSchema>;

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

export const eventTeeSelectionSchema = z.strictObject({
  courseId: documentIdSchema,
  teeId: documentIdSchema,
  teeVersion: z.int().positive(),
  segmentKey: segmentKeySchema,
});
export type EventTeeSelection = z.infer<typeof eventTeeSelectionSchema>;

export const eventRoundInputSchema = z.strictObject({
  ...eventRoundSetup,
  tee: eventTeeSelectionSchema.nullable(),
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

export const eventRoundEntriesSchema = z.strictObject({
  ...documentAuditFields,
  expectedPlayerIds: expectedPlayerIdsSchema,
  confirmedAt: instantSchema,
  confirmedBy: documentIdSchema,
});

export type EventInput = z.infer<typeof eventInputSchema>;
export type EventStatus = z.infer<typeof eventStatusSchema>;
export type EventRoundInput = z.infer<typeof eventRoundInputSchema>;
export type GolfEvent = z.infer<typeof eventSchema> & { id: string };
export type GolfEventRound = z.infer<typeof eventRoundSchema> & { id: string };
export type EventRoundEntries = z.infer<typeof eventRoundEntriesSchema>;
export type AssignedRound = {
  slot: OfficialRound;
  event: GolfEvent;
  eventRound: GolfEventRound;
};

export function officialScoringStatus(
  slot: OfficialRound,
  event: GolfEvent | null | undefined,
  round: GolfEventRound | null | undefined,
) {
  if (
    !event ||
    !round ||
    slot.eventId !== event.id ||
    slot.eventRoundId !== round.id ||
    round.eventId !== event.id ||
    slot.kind !== event.type ||
    slot.seasonId !== event.seasonId ||
    slot.seasonId !== round.seasonId ||
    slot.eventSequence !== round.sequence ||
    round.setupLockedAt === null
  ) {
    return "unavailable";
  }
  if (
    event.status === "cancelled" ||
    round.status === "cancelled" ||
    slot.result.outcome === "cancelled"
  )
    return "cancelled";
  if (slot.result.outcome === "completed" || slot.result.outcome === "pending")
    return slot.result.outcome;
  return "nonCompleted";
}

export function canRecordOfficialDetail(
  { slot, event, eventRound }: AssignedRound,
  activeSeasonId: string | null,
  today: string,
) {
  return (
    slot.seasonId === activeSeasonId &&
    slot.playedOn <= today &&
    event.status !== "cancelled" &&
    eventRound.status !== "cancelled" &&
    (slot.result.outcome === "pending" || slot.result.outcome === "completed")
  );
}

export function canChangeEventStatus(current: EventStatus, next: EventStatus) {
  return current !== next && (current === "open" || next === "open");
}

export function summarizeEventSlots(
  expectedPlayerIds: readonly string[],
  slots: readonly OfficialRound[],
) {
  const byPlayer = new Map(slots.map((slot) => [slot.playerId, slot]));
  const rows = expectedPlayerIds.map((playerId) => ({
    playerId,
    slot: byPlayer.get(playerId) ?? null,
  }));
  return {
    rows,
    missing: rows.filter(({ slot }) => slot === null).length,
    pending: rows.filter(({ slot }) => slot?.result.outcome === "pending")
      .length,
  };
}
