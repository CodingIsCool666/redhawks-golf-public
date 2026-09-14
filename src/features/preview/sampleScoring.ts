import {
  customPracticeSnapshot,
  standardSegments,
} from "../../domain/golf/course";
import { golfMetrics } from "../../domain/golf/metrics";
import { decodeRound, scoreOnlyDetail } from "../../domain/golf/round";
import { holeKey } from "../../domain/golf/values";
import { playerPreviewRounds, type SampleRound } from "./sampleData";

// Local identifiers only. The demo URLs use readable slugs, not document paths.
const seasonId = "sample-fall-2026";
const records = playerPreviewRounds.map((round, index) => {
  const played = Date.parse(round.playedOn + "T18:00:00Z");
  const segmentKey =
    round.length === 18
      ? "full18"
      : round.segment === "Back nine"
        ? "back9"
        : "front9";
  const courseSnapshot = customPracticeSnapshot({
    courseName: round.course,
    teeLabel: round.tee,
    segmentKey,
    holeNumbers: standardSegments[segmentKey],
    pars: round.holes
      ? Object.fromEntries(
          round.holes.map((hole) => [holeKey(hole.number), hole.par]),
        )
      : null,
  });
  return decodeRound(
    `p_10000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    {
      schemaVersion: 1,
      recordState: "active",
      kind: "practice",
      seasonId,
      playerId: round.playerId,
      playedOn: round.playedOn,
      courseSnapshot,
      eventId: null,
      eventRoundId: null,
      eventSequence: null,
      groupAtPlay: null,
      lastCorrectionId: null,
      createdBy: round.playerId,
      createdAt: played,
      updatedAt: played,
      resultRevision: 1,
      resultUpdatedAt: played,
      result: {
        outcome: "completed",
        source: "player",
        grossScore: round.gross,
        confirmedAt: null,
        confirmedBy: null,
        externalKey: null,
      },
      detailRevision: 1,
      detailUpdatedAt: played,
      detailUpdatedBy: round.playerId,
      detail: { ...sampleDetail(round), shortGame: round.shortGame },
    },
  );
});

function sampleDetail(round: SampleRound) {
  if (!round.holes) return scoreOnlyDetail(round.gross);
  return {
    mode: "detailed",
    reportedGross: round.gross,
    holes: Object.fromEntries(
      round.holes.map(({ number, strokes, par }) => [
        holeKey(number),
        {
          strokes,
          putts: null,
          gir: null,
          penaltyStrokes: null,
          fairway: par === 3 ? "na" : "unknown",
        },
      ]),
    ),
  };
}

export function samplePracticeMetrics(length: 9 | 18) {
  return golfMetrics(records, { seasonId, kind: "practice", length });
}
