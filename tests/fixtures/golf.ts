import {
  courseSnapshotSchema,
  standardSegments,
} from "../../src/domain/golf/course";
import type { Segment } from "../../src/domain/golf/course";
import { scoreOnlyDetail } from "../../src/domain/golf/round";
import type {
  PracticeDetail,
  PracticeSubmission,
} from "../../src/domain/golf/round";
import { holeKey, practiceIdSchema } from "../../src/domain/golf/values";

const ninePars = [4, 5, 3, 4, 4, 5, 3, 4, 4] as const;
export const fixtureDate = "2026-09-22";
export const fixtureSeason = "golf-fall";

export function practiceId(number: number): string {
  return practiceIdSchema.parse(
    "p_12345678-1234-4abc-8def-" + String(number).padStart(12, "0"),
  );
}

export function fixtureSegment(key: keyof typeof standardSegments): Segment {
  const holeNumbers = [...standardSegments[key]];
  return {
    holeNumbers,
    pars: Object.fromEntries(
      holeNumbers.map((hole) => [holeKey(hole), ninePars[(hole - 1) % 9]]),
    ),
    length: key === "full18" ? 18 : 9,
    parTotal: key === "full18" ? 72 : 36,
    courseRatingTenths: key === "full18" ? 735 : null,
    slopeRating: key === "full18" ? 138 : null,
    ratingCategory: "Sample category",
    ratingSourceLabel: "Fictional scorecard",
  };
}

export function fixtureSnapshot(key: keyof typeof standardSegments = "full18") {
  return courseSnapshotSchema.parse({
    ...fixtureSegment(key),
    segmentKey: key,
    courseId: "cedar-course",
    teeId: "cedar-blue",
    teeVersion: 1,
    courseName: "Cedar Bluff",
    teeLabel: "Blue tees",
  });
}

export function fixtureDetailed(
  key: keyof typeof standardSegments = "full18",
): PracticeDetail {
  const segment = fixtureSegment(key);
  const holes = segment.holeNumbers.map((hole, index) => {
    const par = ninePars[(hole - 1) % 9] ?? 4;
    return [
      holeKey(hole),
      {
        strokes: par + Number(index < 4),
        putts: 2,
        fairway: par === 3 ? "na" : "hit",
        gir: index >= 4,
        penaltyStrokes: index === 0 ? 1 : 0,
      },
    ] as const;
  });
  return {
    mode: "detailed",
    reportedGross: holes.reduce((sum, [, data]) => sum + data.strokes, 0),
    holes: Object.fromEntries(holes),
  };
}

export function fixtureSubmission(
  number: number,
  playerId = "golf-player",
  gross = 76,
): PracticeSubmission {
  return {
    roundId: practiceId(number),
    playerId,
    seasonId: fixtureSeason,
    playedOn: fixtureDate,
    courseSnapshot: fixtureSnapshot(),
    detail: scoreOnlyDetail(gross),
    baseResultRevision: null,
    baseDetailRevision: null,
  };
}
