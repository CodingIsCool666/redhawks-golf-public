import type { OfficialRoundRepository } from "../../application/golf/repositories";
import {
  officialScoringStatus,
  type AssignedRound,
} from "../../domain/golf/event";

type UpcomingRound =
  | { status: "scheduled"; round: AssignedRound }
  | { status: "review" }
  | { status: "empty" };

const maxSlotChecks = 3;

export function daysUntilRound(today: string, playedOn: string) {
  // Compare calendar dates on one fixed clock, even across a daylight saving change.
  const midnight = (date: string) => Date.parse(date + "T00:00:00Z");
  return (midnight(playedOn) - midnight(today)) / 86_400_000;
}

export async function readUpcomingRound(
  official: Pick<
    OfficialRoundRepository,
    "listPlayerSlots" | "getAssignedRound"
  >,
  uid: string,
  seasonId: string,
  today: string,
): Promise<UpcomingRound> {
  const page = await official.listPlayerSlots(uid, seasonId, null);
  // The feed sorts by played date descending. Its cursor bounds the dates
  // still outside this page, including any rounds sharing its final date.
  if (
    page.invalidCount ||
    (page.nextCursor && page.nextCursor.playedOn >= today)
  )
    return { status: "review" };
  const candidates = page.records
    .filter(
      (slot) => slot.playedOn >= today && slot.result.outcome === "pending",
    )
    .reverse();

  for (const slot of candidates.slice(0, maxSlotChecks)) {
    const round = await official.getAssignedRound(uid, slot.id);
    if (
      !round ||
      round.slot.seasonId !== seasonId ||
      round.slot.playedOn !== slot.playedOn
    )
      return { status: "review" };
    const status = officialScoringStatus(
      round.slot,
      round.event,
      round.eventRound,
    );
    if (status === "unavailable") return { status: "review" };
    if (
      status === "pending" &&
      round.event.status === "open" &&
      round.eventRound.status === "open"
    )
      return { status: "scheduled", round };
  }
  return candidates.length > maxSlotChecks
    ? { status: "review" }
    : { status: "empty" };
}
