import { z } from "zod";
import {
  displayNameSchema,
  rankingVisibilitySchema,
} from "../identity/schemas";
import { rankingPolicySummarySchema } from "./ranking";
import type { RankingEntry } from "./ranking";
import { documentIdSchema, instantSchema, trimmedText } from "./values";

export const rankingPlayerLimit = 60;
export const rankingChunkSize = 4;
export const rankingChunksPerPart = 5;
export const rankingPartCount = 3;
export const rankingChunkCount = rankingChunksPerPart * rankingPartCount;
const count = z.int().nonnegative();
const boundedPlayerCount = count.max(rankingPlayerLimit);

export const rankingAudienceEntrySchema = z
  .strictObject({
    playerId: documentIdSchema,
    displayName: displayNameSchema,
    rank: z.int().min(1).max(rankingPlayerLimit).nullable(),
    provisional: z.boolean(),
    eligibleRounds: count,
    roundsUsed: count.max(30),
    metricTenths: z.int().min(-12_000).max(12_000).nullable(),
    group: z.enum(["varsity", "jv", "unassigned"]).nullable(),
  })
  .refine(
    (entry) =>
      entry.roundsUsed <= entry.eligibleRounds &&
      (entry.provisional
        ? entry.rank === null && entry.metricTenths === null
        : entry.rank !== null &&
          entry.metricTenths !== null &&
          entry.roundsUsed > 0),
  );
export type RankingAudienceEntry = z.infer<typeof rankingAudienceEntrySchema>;

export function audienceEntry(entry: RankingEntry): RankingAudienceEntry {
  return rankingAudienceEntrySchema.parse({
    playerId: entry.playerId,
    displayName: entry.displayName,
    rank: entry.rank,
    provisional: entry.provisional,
    eligibleRounds: entry.eligibleRounds,
    roundsUsed: entry.roundsUsed.length,
    metricTenths: entry.metricTenths,
    group: entry.group,
  });
}

const audienceFields = {
  schemaVersion: z.literal(1),
  seasonId: documentIdSchema,
  policyId: documentIdSchema,
  computedAt: instantSchema,
};
export const rankingAudienceSchema = z.discriminatedUnion("audienceType", [
  z.strictObject({
    ...audienceFields,
    audienceType: z.enum(["coach", "team"]),
    playerId: z.null(),
    entries: z
      .array(rankingAudienceEntrySchema)
      .min(1)
      .max(rankingPlayerLimit)
      .refine(
        (entries) =>
          new Set(entries.map((entry) => entry.playerId)).size ===
          entries.length,
      ),
  }),
  z
    .strictObject({
      ...audienceFields,
      audienceType: z.literal("player"),
      playerId: documentIdSchema,
      entries: z.tuple([rankingAudienceEntrySchema]),
    })
    .refine((audience) => audience.entries[0].playerId === audience.playerId),
]);
export type RankingAudience = z.infer<typeof rankingAudienceSchema>;

export const rankingChunkSchema = z.strictObject({
  schemaVersion: z.literal(1),
  entries: z.array(rankingAudienceEntrySchema).max(rankingChunkSize),
});

export const rankingPartSchema = z.strictObject({
  schemaVersion: z.literal(1),
  entries: z
    .array(rankingAudienceEntrySchema)
    .max(rankingChunkSize * rankingChunksPerPart),
});

export function rankingChunkId(index: number): string {
  return `${Math.floor(index / rankingChunksPerPart)}-${index % rankingChunksPerPart}`;
}

export const rankingBuildSchema = z
  .strictObject({
    ...audienceFields,
    schemaVersion: z.literal(2),
    visibility: rankingVisibilitySchema,
    sourceFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    playerIds: z
      .array(documentIdSchema)
      .min(1)
      .max(rankingPlayerLimit)
      .refine((ids) => new Set(ids).size === ids.length),
    cursor: boundedPlayerCount,
    createdAt: instantSchema,
    createdBy: documentIdSchema,
    teamUpdatedAt: instantSchema,
  })
  .refine((build) =>
    build.visibility === "ownOnly"
      ? build.cursor <= build.playerIds.length
      : build.cursor === 0,
  );

export const rankingPublicationSchema = z
  .strictObject({
    ...audienceFields,
    policyVersion: z.int().positive(),
    rankingType: z.literal("overall"),
    cohort: z.literal("Active team players"),
    visibility: rankingVisibilitySchema,
    publishedAt: instantSchema,
    publishedBy: documentIdSchema,
    eligibleCount: boundedPlayerCount,
    provisionalCount: boundedPlayerCount,
    pendingSlotCount: count,
    exclusionCounts: z.strictObject({
      missingSlots: count,
      unlockedPlayedRounds: count,
      cancelled: count,
      nonCompleted: count,
      missingRating: count,
      outsideSelection: count,
    }),
    acknowledgedIncomplete: z.boolean(),
    sourceFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    sourceCutoffLabel: trimmedText(100),
  })
  .refine(
    (publication) =>
      publication.eligibleCount > 0 &&
      publication.eligibleCount + publication.provisionalCount <=
        rankingPlayerLimit,
  );

const pointerFields = {
  activePublicationId: documentIdSchema.nullable(),
  policyId: documentIdSchema.nullable(),
  publishedAt: instantSchema.nullable(),
};

export const rankingSharingSchema = z.strictObject({
  visibility: z.enum(["ownOnly", "team"]),
  computedAt: instantSchema,
  policy: rankingPolicySummarySchema,
});

export const unpublishedRankingState = {
  schemaVersion: 2,
  activePublicationId: null,
  policyId: null,
  publishedAt: null,
  sharing: null,
} as const;

export const rankingStateSchema = z
  .discriminatedUnion("schemaVersion", [
    z.strictObject({
      ...pointerFields,
      schemaVersion: z.literal(1),
    }),
    z.strictObject({
      ...pointerFields,
      schemaVersion: z.literal(2),
      sharing: rankingSharingSchema.nullable(),
    }),
  ])
  .refine((state) =>
    state.activePublicationId === null
      ? state.policyId === null &&
        state.publishedAt === null &&
        (state.schemaVersion === 1 || state.sharing === null)
      : state.policyId === state.activePublicationId &&
        state.publishedAt !== null &&
        (state.schemaVersion === 1 ||
          state.sharing === null ||
          state.sharing.computedAt <= state.publishedAt),
  );
