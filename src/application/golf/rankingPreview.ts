import type { Team } from "../../domain/identity/schemas";
import { RankingInputError, rankSeason } from "../../domain/golf/ranking";
import type { RankingPolicy } from "../../domain/golf/ranking";
import { rankingPlayerLimit } from "../../domain/golf/rankingPublication";
import { localGolfDate, officialRoundId } from "../../domain/golf/values";
import type { IdentityRepository } from "../identity/repository";
import type {
  EventCursor,
  EventRepository,
  EventRoundCursor,
  GolfPage,
  OfficialRoundRepository,
  PracticeCursor,
} from "./repositories";

export type RankingVisibility = Team["rankingVisibility"];

async function readPages<T, Cursor>(
  loadPage: (cursor: Cursor | null) => Promise<GolfPage<T, Cursor>>,
) {
  const records: T[] = [];
  const visited = new Set<string>();
  let cursor: Cursor | null = null;
  let invalidCount = 0;
  do {
    const page = await loadPage(cursor);
    records.push(...page.records);
    invalidCount += page.invalidCount;
    cursor = page.nextCursor;
    if (cursor !== null) {
      const key = JSON.stringify(cursor);
      if (visited.has(key))
        throw new RankingInputError(
          "The source changed while loading. Calculate the preview again.",
        );
      visited.add(key);
    }
  } while (cursor !== null);
  return { records, invalidCount };
}

async function readInBatches<T, Result>(
  values: readonly T[],
  read: (value: T) => Promise<Result>,
) {
  const results: Result[] = [];
  const size = 4;
  for (let index = 0; index < values.length; index += size) {
    results.push(
      ...(await Promise.all(values.slice(index, index + size).map(read))),
    );
  }
  return results;
}

type PreviewInput = {
  identity: Pick<IdentityRepository, "getTeamContext" | "listRoster">;
  events: Pick<
    EventRepository,
    "listEvents" | "listRounds" | "getRoundEntries"
  >;
  official: Pick<OfficialRoundRepository, "listOfficialRounds">;
  policy: RankingPolicy;
  visibility: RankingVisibility;
  now?: () => Date;
};

export async function loadRankingPreview({
  identity,
  events,
  official,
  policy,
  visibility,
  now = () => new Date(),
}: PreviewInput) {
  const context = await identity.getTeamContext();
  if (!context.season || context.team.activeSeasonId !== policy.seasonId)
    throw new RankingInputError(
      "The active season changed. Reopen the preview.",
    );
  const [rosterPage, eventPage, slotPages] = await Promise.all([
    readPages(async (cursor: string | null) => {
      const page = await identity.listRoster(cursor);
      return {
        records: page.entries,
        nextCursor: page.nextCursor,
        invalidCount: 0,
      };
    }),
    readPages((cursor: EventCursor | null) =>
      events.listEvents(policy.seasonId, cursor),
    ),
    Promise.all(
      policy.eligibleKinds.map((kind) =>
        readPages((cursor: PracticeCursor | null) =>
          official.listOfficialRounds(policy.seasonId, kind, null, cursor),
        ),
      ),
    ),
  ]);
  const seasonEvents = eventPage.records.filter((event) =>
    policy.eligibleKinds.includes(event.type),
  );
  const roundPages = await readInBatches(seasonEvents, (event) =>
    readPages((cursor: EventRoundCursor | null) =>
      events.listRounds(event.id, cursor),
    ),
  );
  const allRounds = roundPages.flatMap((page) => page.records);
  const eventById = new Map(seasonEvents.map((event) => [event.id, event]));
  const eventRoundById = new Map(allRounds.map((round) => [round.id, round]));
  const playedThrough = localGolfDate(now(), context.team.timezone);
  const roundsForCoverage = allRounds.filter(
    (round) =>
      eventById.get(round.eventId)?.status !== "cancelled" &&
      round.status !== "cancelled" &&
      round.playedOn <= playedThrough &&
      round.courseSnapshot.length === 18,
  );
  const expectedLists = await readInBatches(
    roundsForCoverage.filter((round) => round.setupLockedAt !== null),
    async (round) => ({
      id: round.id,
      entries: await events.getRoundEntries(round.id),
    }),
  );
  const latestContext = await identity.getTeamContext();
  if (
    latestContext.team.activeSeasonId !== policy.seasonId ||
    latestContext.team.timezone !== context.team.timezone ||
    latestContext.season?.startsOn !== context.season.startsOn ||
    latestContext.season?.endsOn !== context.season.endsOn
  )
    throw new RankingInputError(
      "The active season changed. Reopen the preview.",
    );
  if (context.team.updatedAt !== latestContext.team.updatedAt)
    throw new RankingInputError(
      "Team access or publication changed. Calculate the preview again.",
    );
  const asOf = now().getTime();
  if (localGolfDate(new Date(asOf), context.team.timezone) !== playedThrough)
    throw new RankingInputError(
      "The team date changed. Calculate the preview again.",
    );
  const roster = rosterPage.records;
  const slots = slotPages.flatMap((page) => page.records);
  const playedSlots = slots.filter((slot) => slot.playedOn <= playedThrough);
  const ranking = rankSeason(
    { ...context.season, id: policy.seasonId },
    policy,
    {
      roster,
      rounds: playedSlots,
      events: eventById,
      eventRounds: eventRoundById,
      asOf,
    },
  );
  const activeIds = new Set(
    roster.filter((player) => player.active).map((player) => player.uid),
  );
  const presentSlotIds = new Set(slots.map((slot) => slot.id));
  let missingSlots = 0;
  let missingLockedLists = 0;
  for (const { id, entries } of expectedLists) {
    const eventRound = eventRoundById.get(id);
    if (!entries || !eventRound) {
      missingLockedLists += 1;
      continue;
    }
    for (const uid of entries.expectedPlayerIds) {
      if (
        activeIds.has(uid) &&
        !presentSlotIds.has(officialRoundId(eventRound.eventId, id, uid))
      ) {
        missingSlots += 1;
      }
    }
  }
  const unlockedPlayedRounds = roundsForCoverage.length - expectedLists.length;
  const unreadable =
    eventPage.invalidCount +
    [...roundPages, ...slotPages].reduce(
      (sum, page) => sum + page.invalidCount,
      0,
    ) +
    seasonEvents.length -
    eventById.size +
    allRounds.length -
    eventRoundById.size +
    ranking.excluded.unavailable +
    ranking.excluded.duplicateSlots +
    missingLockedLists;

  // Include the official result fields and their revisions. Supplemental cards
  // and the preview timestamp have no effect on the standings.
  const signature = JSON.stringify([
    {
      seasonId: policy.seasonId,
      eligibleKinds: [...policy.eligibleKinds].sort(),
      length: policy.length,
      metric: policy.metric,
      windowSize: policy.windowSize,
      minimumRounds: policy.minimumRounds,
      tieDecimals: policy.tieDecimals,
      groupMode: policy.groupMode,
    },
    visibility,
    latestContext.team.rankingVisibility,
    context.team.timezone,
    context.season.startsOn,
    context.season.endsOn,
    sortTuples(
      roster
        .filter((player) => player.active)
        .map((player) => [player.uid, player.displayName, player.group]),
    ),
    sortTuples(
      seasonEvents.map((event) => [event.id, event.type, event.status]),
    ),
    sortTuples(
      roundsForCoverage.map((round) => [
        round.id,
        round.eventId,
        round.status,
        round.sequence,
        round.playedOn,
        round.setupLockedAt,
        round.courseSnapshot.length,
      ]),
    ),
    sortTuples(
      expectedLists.map(({ id, entries }) => [
        id,
        entries ? [...entries.expectedPlayerIds].sort() : null,
      ]),
    ),
    sortTuples(
      playedSlots.map((slot) => [
        slot.id,
        slot.resultRevision,
        slot.resultUpdatedAt,
        slot.resultUpdatedAt <= asOf,
        slot.playedOn,
        slot.result.outcome,
        slot.result.grossScore,
        slot.result.confirmedAt,
        slot.result.confirmedAt !== null && slot.result.confirmedAt <= asOf,
        slot.result.confirmedBy,
        slot.result.source,
        slot.courseSnapshot.length,
        slot.courseSnapshot.courseRatingTenths,
        slot.courseSnapshot.slopeRating,
      ]),
    ),
    unreadable,
  ]);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(signature),
  );
  const sourceFingerprint = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return {
    policy,
    visibility,
    sourceFingerprint,
    currentVisibility: latestContext.team.rankingVisibility,
    activePolicyId: latestContext.team.activePolicyId,
    teamUpdatedAt: latestContext.team.updatedAt,
    timeZone: context.team.timezone,
    ranking,
    missingSlots,
    unlockedPlayedRounds,
    unreadable,
    activePlayers: activeIds.size,
  };
}

function sortTuples(values: [string, ...unknown[]][]) {
  return values.map((value) => JSON.stringify(value)).sort();
}

export type RankingPreview = Awaited<ReturnType<typeof loadRankingPreview>>;

export function previewReadiness(
  preview: RankingPreview,
  sourceChanged: boolean,
  acknowledged: boolean,
) {
  if (sourceChanged) return "stale";
  if (preview.unreadable > 0) return "unreadable";
  if (preview.activePlayers > rankingPlayerLimit) return "rosterTooLarge";
  if (preview.ranking.rankedCount === 0) return "insufficientScores";
  const requiresReview =
    preview.missingSlots > 0 ||
    preview.unlockedPlayedRounds > 0 ||
    preview.ranking.excluded.pending > 0 ||
    preview.ranking.excluded.missingRating > 0;
  return requiresReview && !acknowledged ? "reviewRequired" : "ready";
}
