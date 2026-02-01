import { z } from "zod";
import type { RosterEntry, Season } from "../identity/schemas";
import { eventTypeSchema, officialScoringStatus } from "./event";
import type { GolfEvent, GolfEventRound } from "./event";
import { compareRoundOrder, normalizedTenthsFraction } from "./metrics";
import type { OfficialRound, RoundRecord } from "./round";
import {
  documentIdSchema,
  instantSchema,
  officialRoundId,
  trimmedText,
} from "./values";

const scoringSettings = {
  eligibleKinds: z
    .array(eventTypeSchema)
    .min(1)
    .max(2)
    .refine((kinds) => new Set(kinds).size === kinds.length)
    .readonly(),
  metric: z.enum(["normalizedMean", "grossMean"]),
  windowSize: z.int().min(5).max(30),
  minimumRounds: z.int().positive(),
};

function validMinimum(policy: { minimumRounds: number; windowSize: number }) {
  return policy.minimumRounds <= policy.windowSize;
}

export const rankingPolicySummarySchema = z
  .strictObject(scoringSettings)
  .refine(validMinimum);

export const rankingPolicySchema = z
  .strictObject({
    ...scoringSettings,
    schemaVersion: z.literal(1),
    version: z.int().positive(),
    seasonId: documentIdSchema,
    name: trimmedText(80),
    length: z.literal(18),
    tieDecimals: z.literal(1),
    groupMode: z.enum(["team", "currentGroup"]),
    createdBy: documentIdSchema,
    createdAt: instantSchema,
  })
  .refine(validMinimum, {
    path: ["minimumRounds"],
    message: "The minimum cannot exceed the ranking window.",
  })
  .readonly();
export type RankingPolicy = z.infer<typeof rankingPolicySchema>;
type RankingSettings = Omit<
  RankingPolicy,
  "schemaVersion" | "version" | "createdBy" | "createdAt"
>;

type CohortPlayer = Pick<
  RosterEntry,
  "uid" | "displayName" | "group" | "active"
>;
type RankingSeason = Pick<Season, "startsOn" | "endsOn"> & { id: string };
type RankingSource = {
  roster: readonly CohortPlayer[];
  rounds: readonly RoundRecord[];
  events: ReadonlyMap<string, GolfEvent>;
  eventRounds: ReadonlyMap<string, GolfEventRound>;
  asOf: number;
};

export type RankingEntry = {
  playerId: string;
  displayName: string;
  group: CohortPlayer["group"];
  eligibleRounds: number;
  roundsUsed: string[];
  metricTenths: number | null;
  provisional: boolean;
  rank: number | null;
};

type ScoredSlot = {
  slot: OfficialRound;
  value: { numerator: number; denominator: number };
};

export class RankingInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RankingInputError";
  }
}

export function versionRankingPolicy(
  settings: RankingSettings,
  audit: Pick<RankingPolicy, "createdBy" | "createdAt">,
  previous: RankingPolicy | null,
) {
  if (previous && previous.seasonId !== settings.seasonId)
    throw new RankingInputError(
      "A ranking policy version belongs to one season.",
    );
  return rankingPolicySchema.parse({
    ...settings,
    ...audit,
    schemaVersion: 1,
    version: (previous?.version ?? 0) + 1,
  });
}

export function rankSeason(
  season: RankingSeason,
  policy: RankingPolicy,
  source: RankingSource,
) {
  if (season.id !== policy.seasonId)
    throw new RankingInputError("Choose the season for this ranking policy.");
  const asOf = instantSchema.parse(source.asOf);
  const rosterIds = new Set(source.roster.map((player) => player.uid));
  if (rosterIds.size !== source.roster.length)
    throw new RankingInputError(
      "Reload the roster before calculating rankings.",
    );
  const activePlayers = source.roster.filter((player) => player.active);
  const scored = new Map<string, ScoredSlot[]>(
    activePlayers.map((player) => [player.uid, []]),
  );
  const slots = new Map<string, OfficialRound>();
  const duplicateSlots = new Set<string>();
  const excluded = {
    duplicateSlots: 0,
    inactivePlayer: 0,
    wrongLength: 0,
    outsideCutoff: 0,
    unavailable: 0,
    pending: 0,
    cancelled: 0,
    nonCompleted: 0,
    missingRating: 0,
  };
  for (const round of source.rounds) {
    if (
      round.recordState !== "active" ||
      round.kind === "practice" ||
      round.seasonId !== season.id ||
      !policy.eligibleKinds.includes(round.kind)
    )
      continue;
    if (slots.has(round.id)) duplicateSlots.add(round.id);
    else slots.set(round.id, round);
  }
  excluded.duplicateSlots = duplicateSlots.size;

  for (const slot of slots.values()) {
    if (duplicateSlots.has(slot.id)) continue;
    const playerSlots = scored.get(slot.playerId);
    if (!playerSlots) {
      excluded.inactivePlayer += 1;
      continue;
    }
    const result = rankingSlotResult(slot, season, policy.length, source, asOf);
    if (typeof result === "string") {
      excluded[result] += 1;
      continue;
    }
    const { grossScore } = result;
    const value =
      policy.metric === "grossMean"
        ? { numerator: grossScore * 10, denominator: 1 }
        : normalizedTenthsFraction(slot.courseSnapshot, grossScore);
    if (!value) excluded.missingRating += 1;
    else playerSlots.push({ slot, value });
  }

  const cohorts = new Map<string, RankingEntry[]>();
  for (const player of activePlayers) {
    const eligible = scored.get(player.uid) ?? [];
    const latest = eligible
      .sort((a, b) => compareRoundOrder(b.slot, a.slot))
      .slice(0, policy.windowSize);
    const provisional = latest.length < policy.minimumRounds;
    const entry = {
      playerId: player.uid,
      displayName: player.displayName,
      group: player.group,
      eligibleRounds: eligible.length,
      roundsUsed: latest.map(({ slot }) => slot.id),
      metricTenths: provisional ? null : roundedMeanTenths(latest),
      provisional,
      rank: null,
    };
    const key = policy.groupMode === "team" ? "team" : player.group;
    const existing = cohorts.get(key);
    if (existing) existing.push(entry);
    else cohorts.set(key, [entry]);
  }
  const entries = [...cohorts.keys()]
    .sort()
    .flatMap((key) => placeCohort(cohorts.get(key) ?? []));
  const provisionalCount = entries.filter((entry) => entry.provisional).length;
  return {
    entries,
    asOf,
    excluded,
    provisionalCount,
    rankedCount: entries.length - provisionalCount,
  };
}

function rankingSlotResult(
  slot: OfficialRound,
  season: RankingSeason,
  length: 18,
  source: RankingSource,
  asOf: number,
) {
  if (slot.courseSnapshot.length !== length) return "wrongLength";
  if (
    slot.playedOn < season.startsOn ||
    slot.playedOn > season.endsOn ||
    slot.resultUpdatedAt > asOf ||
    (slot.result.confirmedAt !== null && slot.result.confirmedAt > asOf)
  )
    return "outsideCutoff";
  if (
    slot.id !== officialRoundId(slot.eventId, slot.eventRoundId, slot.playerId)
  )
    return "unavailable";
  const status = officialScoringStatus(
    slot,
    source.events.get(slot.eventId),
    source.eventRounds.get(slot.eventRoundId),
  );
  if (status !== "completed") return status;
  if (
    slot.resultRevision < 1 ||
    slot.result.grossScore === null ||
    slot.result.confirmedBy === null ||
    slot.result.confirmedAt === null
  )
    return "unavailable";
  return { grossScore: slot.result.grossScore };
}

function roundedMeanTenths(slots: readonly ScoredSlot[]) {
  let numerator = 0n;
  let denominator = 1n;
  for (const { value } of slots) {
    const divisor = BigInt(value.denominator);
    numerator = numerator * divisor + BigInt(value.numerator) * denominator;
    denominator *= divisor;
  }
  denominator *= BigInt(slots.length);
  // Each value is already expressed in tenths. Round the aggregate just once.
  const magnitude = numerator < 0n ? -numerator : numerator;
  const rounded = Number((2n * magnitude + denominator) / (2n * denominator));
  return numerator < 0n && rounded > 0 ? -rounded : rounded;
}

function compareText(a: string, b: string) {
  return a === b ? 0 : a < b ? -1 : 1;
}

function placeCohort(entries: RankingEntry[]) {
  entries.sort((a, b) => {
    if (a.metricTenths !== b.metricTenths)
      return (a.metricTenths ?? Infinity) - (b.metricTenths ?? Infinity);
    return (
      compareText(
        a.displayName.normalize("NFKC").toLowerCase(),
        b.displayName.normalize("NFKC").toLowerCase(),
      ) || compareText(a.playerId, b.playerId)
    );
  });
  let previous: number | null = null;
  let rank = 0;
  return entries.map((entry, index) => {
    if (entry.metricTenths === null) return entry;
    if (entry.metricTenths !== previous) rank = index + 1;
    previous = entry.metricTenths;
    return { ...entry, rank };
  });
}
