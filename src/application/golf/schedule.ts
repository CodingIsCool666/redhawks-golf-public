import type {
  EventRepository,
  GolfPage,
  OfficialRoundRepository,
} from "./repositories";
import type { ScheduleItem } from "../../domain/golf/schedule";
import type { GolfEvent, GolfEventRound } from "../../domain/golf/event";
import { officialScoringStatus } from "../../domain/golf/event";

async function collect<T, C>(
  fetch: (cursor: C | null) => Promise<GolfPage<T, C>>,
) {
  const records: T[] = [];
  let cursor: C | null = null;
  let incomplete = false;
  do {
    const page: GolfPage<T, C> = await fetch(cursor);
    incomplete ||= page.invalidCount > 0;
    records.push(...page.records);
    cursor = page.nextCursor;
  } while (cursor !== null);
  return { records, incomplete };
}

export async function loadSchedule(
  events: Pick<EventRepository, "listTournaments" | "listRounds" | "getLineup">,
  official: Pick<OfficialRoundRepository, "listOfficialRounds">,
  seasonId: string,
  playerId: string | null,
) {
  const tournaments = await collect((cursor: string | null) =>
    events.listTournaments(seasonId, cursor),
  );
  let incomplete = tournaments.incomplete;
  const rows: { event: GolfEvent; round: GolfEventRound | null }[] = [];
  // Each round query is scoped to one current tournament. Keep undated events visible.
  const batchSize = 6;
  for (
    let offset = 0;
    offset < tournaments.records.length;
    offset += batchSize
  ) {
    const batch = tournaments.records.slice(offset, offset + batchSize);
    await Promise.all(
      batch.map(async (event) => {
        if (event.seasonId !== seasonId || event.type !== "tournament") {
          incomplete = true;
          return;
        }
        const rounds = await collect(
          (cursor: Parameters<EventRepository["listRounds"]>[1]) =>
            events.listRounds(event.id, cursor),
        );
        incomplete ||= rounds.incomplete;
        if (!rounds.records.length && !rounds.incomplete)
          rows.push({ event, round: null });
        for (const round of rounds.records) {
          if (round.seasonId !== seasonId || round.eventId !== event.id) {
            incomplete = true;
            continue;
          }
          rows.push({ event, round });
        }
      }),
    );
  }
  // A private scorecard can exist on an older round before a coach shares names.
  const slots =
    playerId && rows.some(({ round }) => round && round.setupLockedAt !== null)
      ? await collect(
          (
            cursor: Parameters<
              OfficialRoundRepository["listOfficialRounds"]
            >[3],
          ) =>
            official.listOfficialRounds(
              seasonId,
              "tournament",
              playerId,
              cursor,
            ),
        )
      : { records: [], incomplete: false };
  incomplete ||= slots.incomplete;
  const byRound = new Map(
    slots.records.map((slot) => [slot.eventRoundId, slot]),
  );
  const items: ScheduleItem[] = [];
  for (let offset = 0; offset < rows.length; offset += batchSize) {
    const batch = await Promise.all(
      rows
        .slice(offset, offset + batchSize)
        .map(async ({ event, round }): Promise<ScheduleItem> => {
          const slot = round ? byRound.get(round.id) : undefined;
          const result = slot
            ? officialScoringStatus(slot, event, round)
            : null;
          const validSlot =
            !!slot && slot.playerId === playerId && result !== "unavailable";
          if (slot && !validSlot) incomplete = true;
          const lineup = round ? await events.getLineup(round.id) : null;
          const players =
            lineup?.displayNames.map((name, i) => ({
              name,
              self: lineup.playerIds[i] === playerId,
            })) ?? [];
          const status =
            event.status === "cancelled" || round?.status === "cancelled"
              ? "cancelled"
              : event.status === "closed" || round?.status === "closed"
                ? "closed"
                : "open";
          const withdrawn = result === "cancelled" || result === "nonCompleted";
          return {
            id: round?.id ?? "undated-" + event.id,
            eventId: event.id,
            name: event.name,
            status,
            date: round?.playedOn ?? null,
            sequence: round?.sequence ?? null,
            course: round?.courseSnapshot.courseName ?? null,
            holes: round?.courseSnapshot.length ?? null,
            players,
            selected:
              status !== "cancelled" &&
              !withdrawn &&
              (lineup ? players.some((p) => p.self) : validSlot),
            scorecardId: validSlot ? slot.id : null,
            finished: result === "completed",
          };
        }),
    );
    items.push(...batch);
  }
  return { items, incomplete };
}
