import { doc, serverTimestamp } from "firebase/firestore";
import type { DocumentReference, WriteBatch } from "firebase/firestore";
import { officialRoundId } from "../../src/domain/golf/values";
import { fixtureSnapshot } from "../fixtures/golf";

export function seedRankingFixture(batch: WriteBatch, team: DocumentReference) {
  const eventId = "ranking-example-qualifier";
  const seasonId = "fall-2026";
  const coach = "demo-coach";
  const player = "demo-entrant";
  const audit = {
    schemaVersion: 1,
    createdBy: coach,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  batch.set(doc(team, "events", eventId), {
    ...audit,
    name: "Fictional Ranking Qualifier",
    seasonId,
    type: "qualifier",
    format: "individualStrokePlay",
    status: "open",
  });
  const outcomes = [76, 78, null] as const;
  for (const [index, grossScore] of outcomes.entries()) {
    const roundId = `ranking-example-round-${index + 1}`;
    const playedOn = `2026-10-${14 + index}`;
    const courseSnapshot =
      grossScore === 78
        ? { ...fixtureSnapshot(), courseRatingTenths: null, slopeRating: null }
        : fixtureSnapshot();
    batch.set(doc(team, "eventRounds", roundId), {
      ...audit,
      eventId,
      seasonId,
      sequence: index + 1,
      playedOn,
      courseSnapshot,
      setupLockedAt: serverTimestamp(),
      status: "open",
    });
    batch.set(doc(team, "eventRoundEntries", roundId), {
      ...audit,
      expectedPlayerIds: index === 0 ? [player, "demo-player"] : [player],
      confirmedAt: serverTimestamp(),
      confirmedBy: coach,
    });
    batch.set(doc(team, "rounds", officialRoundId(eventId, roundId, player)), {
      ...audit,
      recordState: "active",
      kind: "qualifier",
      playerId: player,
      seasonId,
      playedOn,
      courseSnapshot,
      eventId,
      eventRoundId: roundId,
      eventSequence: index + 1,
      groupAtPlay: null,
      lastCorrectionId: null,
      result: {
        outcome: grossScore === null ? "pending" : "completed",
        grossScore,
        source: "coach",
        confirmedAt: grossScore === null ? null : serverTimestamp(),
        confirmedBy: grossScore === null ? null : coach,
        externalKey: null,
      },
      resultRevision: grossScore === null ? 0 : 1,
      resultUpdatedAt: serverTimestamp(),
      detail: { mode: "none" },
      detailRevision: 0,
      detailUpdatedBy: null,
      detailUpdatedAt: null,
    });
  }
}
