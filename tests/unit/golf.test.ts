import { Timestamp } from "firebase/firestore";
import { describe, expect, it } from "vitest";
import {
  courseSnapshotSchema,
  customPracticeSnapshot,
  standardSegments,
  teeInputSchema,
} from "../../src/domain/golf/course";
import {
  equalPlayerMean,
  golfMetrics,
  shortGameMetrics,
} from "../../src/domain/golf/metrics";
import {
  decodeRound,
  emptyQuickCounts,
  practiceSubmissionSchema,
  scoreOnlyDetail,
} from "../../src/domain/golf/round";
import type { PracticeDetail } from "../../src/domain/golf/round";
import {
  localDateSchema,
  localGolfDate,
  officialRoundId,
  recentGolfDates,
} from "../../src/domain/golf/values";
import { firestoreRound } from "../../src/infrastructure/firebase/golfConverters";
import {
  fixtureDate,
  fixtureDetailed,
  fixtureSeason,
  fixtureSegment,
  fixtureSnapshot,
  fixtureSubmission,
  practiceId,
} from "../fixtures/golf";

const stamp = 1_790_000_000_000;
const playerId = "golf-player";
const practiceSelection = {
  seasonId: fixtureSeason,
  length: 18,
  kind: "practice",
} as const;

function rawPractice(
  detail: PracticeDetail,
  courseSnapshot = fixtureSnapshot(),
  playedOn = fixtureDate,
) {
  return {
    schemaVersion: 1,
    recordState: "active",
    kind: "practice",
    playerId,
    seasonId: fixtureSeason,
    playedOn,
    courseSnapshot,
    eventId: null,
    eventRoundId: null,
    eventSequence: null,
    groupAtPlay: null,
    lastCorrectionId: null,
    result: {
      outcome: "completed",
      grossScore: detail.reportedGross,
      source: "player",
      confirmedAt: null,
      confirmedBy: null,
      externalKey: null,
    },
    resultRevision: 1,
    detail,
    detailRevision: 1,
    detailUpdatedBy: playerId,
    detailUpdatedAt: stamp,
    resultUpdatedAt: stamp,
    createdAt: stamp,
    createdBy: playerId,
    updatedAt: stamp,
  };
}

function practiceRound(
  number: number,
  detail: PracticeDetail,
  snapshot = fixtureSnapshot(),
  playedOn = fixtureDate,
) {
  return decodeRound(
    practiceId(number),
    rawPractice(detail, snapshot, playedOn),
  );
}

function rawOfficial(
  sequence: number,
  grossScore: number | null,
  outcome: string,
  detail: PracticeDetail,
) {
  return {
    ...rawPractice(detail),
    kind: "tournament",
    eventId: "fall-invite",
    eventRoundId: "slot-" + sequence,
    eventSequence: sequence,
    createdBy: "golf-coach",
    result: {
      outcome,
      grossScore,
      source: "coach",
      externalKey: null,
      confirmedAt: outcome === "pending" ? null : stamp,
      confirmedBy: outcome === "pending" ? null : "golf-coach",
    },
  };
}

describe("golf record validation", () => {
  it("limits short-game observations to played holes and consistent stroke totals", () => {
    const back = {
      ...fixtureSubmission(1),
      courseSnapshot: fixtureSnapshot("back9"),
      detail: {
        ...scoreOnlyDetail(43),
        shortGame: {
          h10: { upAndDown: false, proximityFeet: 0, strokesInside160: 3 },
        },
      },
    };
    expect(practiceSubmissionSchema.parse(back).detail).toEqual(back.detail);
    for (const shortGame of [
      { h01: back.detail.shortGame.h10 },
      { h10: { upAndDown: null, proximityFeet: null, strokesInside160: null } },
      {
        h10: { ...back.detail.shortGame.h10, strokesInside160: 35 },
        h11: { ...back.detail.shortGame.h10, strokesInside160: 10 },
      },
      { h10: { ...back.detail.shortGame.h10, proximityFeet: 1.5 } },
    ]) {
      expect(
        practiceSubmissionSchema.safeParse({
          ...back,
          detail: { ...back.detail, shortGame },
        }).success,
      ).toBe(false);
    }
    const detailed = fixtureDetailed();
    expect(
      practiceSubmissionSchema.safeParse({
        ...fixtureSubmission(2),
        detail: {
          ...detailed,
          shortGame: {
            h01: { upAndDown: null, proximityFeet: null, strokesInside160: 6 },
          },
        },
      }).success,
    ).toBe(false);
  });

  it("keeps the team’s local date across midnight and validates calendar dates", () => {
    expect(
      localGolfDate(new Date("2026-11-01T04:30:00Z"), "America/Chicago"),
    ).toBe("2026-10-31");
    expect(
      localGolfDate(new Date("2026-11-01T06:30:00Z"), "America/Chicago"),
    ).toBe("2026-11-01");
    expect(localDateSchema.safeParse("2026-02-29").success).toBe(false);
    expect(localDateSchema.safeParse("2028-02-29").success).toBe(true);
  });

  it("keeps both ends of a recent calendar window in team-local dates", () => {
    expect(
      recentGolfDates(new Date("2026-11-30T04:30:00Z"), "America/Chicago", 30),
    ).toEqual({ from: "2026-10-31", through: "2026-11-29" });
    expect(
      recentGolfDates(new Date("2028-03-01T05:30:00Z"), "America/Chicago", 90),
    ).toEqual({ from: "2027-12-02", through: "2028-02-29" });
  });

  it("binds standard segments to actual hole numbers with consistent pars", () => {
    const front = fixtureSegment("front9");
    const back = fixtureSegment("back9");
    expect(fixtureSnapshot("full18").parTotal).toBe(72);
    expect(fixtureSnapshot("front9").holeNumbers).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9,
    ]);
    expect(fixtureSnapshot("back9")).toMatchObject({
      holeNumbers: [10, 11, 12, 13, 14, 15, 16, 17, 18],
      courseRatingTenths: null,
      slopeRating: null,
    });
    expect(
      courseSnapshotSchema.safeParse({
        ...fixtureSnapshot("back9"),
        pars: front.pars,
      }).success,
    ).toBe(false);
    expect(
      courseSnapshotSchema.safeParse({ ...fixtureSnapshot(), parTotal: 71 })
        .success,
    ).toBe(false);
    expect(
      teeInputSchema.safeParse({
        courseId: "test-course",
        label: "Blue",
        ratingCategory: null,
        active: true,
        segments: { full18: front, front9: back },
      }).success,
    ).toBe(false);
  });

  it("accepts total-only custom practice while requiring known pars for detail", () => {
    const courseSnapshot = customPracticeSnapshot({
      courseName: "Sample municipal course",
      teeLabel: null,
      segmentKey: "full18",
      holeNumbers: [...standardSegments.full18],
      pars: null,
    });
    expect(
      practiceSubmissionSchema.safeParse({
        ...fixtureSubmission(1),
        courseSnapshot,
      }).success,
    ).toBe(true);
    expect(
      practiceSubmissionSchema.safeParse({
        ...fixtureSubmission(1),
        courseSnapshot,
        detail: fixtureDetailed(),
      }).success,
    ).toBe(false);
    const metrics = golfMetrics(
      [practiceRound(1, scoreOnlyDetail(75), courseSnapshot)],
      practiceSelection,
    );
    expect(metrics.scoringAverage.value).toBe(75);
    expect(metrics.scoringToPar).toMatchObject({
      value: null,
      eligibleCount: 1,
      coverageCount: 0,
    });
    expect(metrics.normalizedMean.value).toBeNull();
  });

  it("rejects inconsistent detailed scores, par-3 fairways and unpaired quick stats", () => {
    const detail = fixtureDetailed();
    if (detail.mode !== "detailed")
      throw new Error("Expected a detailed fixture.");
    const invalidHole = (key: "h01" | "h03", fields: object) => ({
      ...detail,
      holes: { ...detail.holes, [key]: { ...detail.holes[key], ...fields } },
    });
    for (const corrupt of [
      { ...detail, reportedGross: detail.reportedGross - 1 },
      invalidHole("h01", { putts: 5, penaltyStrokes: 1 }),
      invalidHole("h03", { fairway: "hit" }),
      {
        mode: "quick",
        reportedGross: 76,
        counts: { ...emptyQuickCounts, girHits: 1 },
      },
    ]) {
      expect(
        practiceSubmissionSchema.safeParse({
          ...fixtureSubmission(1),
          detail: corrupt,
        }).success,
      ).toBe(false);
    }
    expect(() =>
      decodeRound(practiceId(1), { ...rawPractice(detail), detailRevision: 2 }),
    ).toThrow();
  });
});

describe("golf statistics", () => {
  it("charts recorded short-game holes by round and preserves misses and hole-outs", () => {
    const first = practiceRound(1, {
      ...scoreOnlyDetail(78),
      shortGame: {
        h01: { upAndDown: false, proximityFeet: 0, strokesInside160: 3 },
        h03: { upAndDown: true, proximityFeet: 30, strokesInside160: 4 },
      },
    });
    const second = practiceRound(2, {
      ...fixtureDetailed(),
      shortGame: {
        h02: { upAndDown: true, proximityFeet: 15, strokesInside160: null },
        h04: { upAndDown: true, proximityFeet: null, strokesInside160: 2 },
      },
    });
    const back = practiceRound(
      3,
      scoreOnlyDetail(39),
      fixtureSnapshot("back9"),
    );
    const old = practiceRound(4, scoreOnlyDetail(77));
    const official = (sequence: number, confirmed: number) => {
      if (first.recordState !== "active" || first.kind !== "practice")
        throw new Error("Expected an active practice fixture.");
      const raw = rawOfficial(sequence, confirmed, "completed", first.detail);
      return decodeRound(
        officialRoundId(raw.eventId, raw.eventRoundId, playerId),
        raw,
      );
    };
    const rounds = [back, second, old, first, official(1, 77), official(2, 78)];
    const metrics = golfMetrics(rounds, practiceSelection);
    expect(metrics.shortGame).toMatchObject({
      upAndDown: { value: 75, numerator: 3, denominator: 4 },
      proximity100: { value: 15, numerator: 45, denominator: 3, unit: "feet" },
      threeOrBetter160: { numerator: 2, denominator: 3 },
    });
    expect(
      metrics.shortGameTrend.map(({ id, metrics }) => [
        id,
        metrics.proximity100.value,
      ]),
    ).toEqual([
      [first.id, 15],
      [second.id, 15],
      [old.id, null],
    ]);
    const tournament = {
      ...practiceSelection,
      kind: "tournament",
      eligibleEventRoundIds: new Set(["slot-1", "slot-2"]),
    } as const;
    const tournamentMetrics = golfMetrics(rounds, tournament);
    expect(tournamentMetrics.shortGame.upAndDown).toMatchObject({
      value: 50,
      denominator: 2,
    });
    expect(
      tournamentMetrics.shortGameTrend.map(
        ({ metrics }) => metrics.upAndDown.value,
      ),
    ).toEqual([null, 50]);
    expect(
      golfMetrics(rounds, { ...practiceSelection, length: 9 }).shortGame,
    ).toEqual(shortGameMetrics([]));
    expect(
      shortGameMetrics([
        { upAndDown: false, proximityFeet: 0, strokesInside160: 4 },
      ]),
    ).toMatchObject({
      upAndDown: { value: 0, numerator: 0, denominator: 1 },
      proximity100: { value: 0, numerator: 0, denominator: 1 },
      threeOrBetter160: { value: 0, numerator: 0, denominator: 1 },
    });
  });

  it("separates 9 and 18 holes and reports empty samples and tied best rounds", () => {
    const rounds = [76, 74, 78, 72, 75].map((gross, index) =>
      practiceRound(index, scoreOnlyDetail(gross)),
    );
    rounds.push(
      practiceRound(9, scoreOnlyDetail(39), fixtureSnapshot("back9")),
    );
    const metrics = golfMetrics(rounds, practiceSelection);
    expect(metrics.scoringAverage).toMatchObject({
      value: 75,
      numerator: 375,
      denominator: 5,
    });
    expect(metrics.scoringToPar.value).toBe(3);
    expect(metrics.bestRounds.map((round) => round.id)).toEqual([
      practiceId(3),
    ]);
    expect(metrics.trend.map((point) => point.movingMean)).toEqual([
      null,
      null,
      null,
      null,
      75,
    ]);
    expect(
      golfMetrics(rounds, { ...practiceSelection, length: 9 }).scoringAverage
        .value,
    ).toBe(39);
    expect(golfMetrics([], practiceSelection).scoringAverage).toMatchObject({
      value: null,
      numerator: null,
      denominator: 0,
    });
    rounds.push(practiceRound(10, scoreOnlyDetail(72)));
    expect(
      golfMetrics(rounds, practiceSelection).bestRounds.map(
        (round) => round.id,
      ),
    ).toEqual([practiceId(3), practiceId(10)]);
  });

  it("weights known opportunities and leaves partial putts out of the full-round average", () => {
    const first = practiceRound(1, {
      mode: "quick",
      reportedGross: 76,
      counts: {
        ...emptyQuickCounts,
        firHits: 2,
        firOpportunities: 4,
        girHits: 8,
        girRecordedHoles: 12,
        putts: 23,
        puttingRecordedHoles: 12,
        threePuttHoles: 2,
        threePuttRecordedHoles: 12,
        scrambleSuccesses: 3,
        scrambleOpportunities: 7,
      },
    });
    const second = practiceRound(2, {
      mode: "quick",
      reportedGross: 74,
      counts: { ...emptyQuickCounts, firHits: 9, firOpportunities: 10 },
    });
    const metrics = golfMetrics([first, second], practiceSelection);
    expect(metrics.fir).toMatchObject({
      value: (100 * 11) / 14,
      numerator: 11,
      denominator: 14,
      eligibleCount: 28,
    });
    expect(metrics.gir).toMatchObject({
      value: (100 * 8) / 12,
      denominator: 12,
      eligibleCount: 36,
    });
    expect(metrics.scrambling.value).toBeCloseTo((100 * 3) / 7);
    expect(metrics.threePuttRate).toMatchObject({
      value: (100 * 2) / 12,
      coverageCount: 12,
    });
    expect(metrics.puttsPerRound.value).toBeNull();
    expect(metrics.penaltiesPerRound.value).toBeNull();
  });

  it("separates par-3 N/A, known zero, missing stats and score distribution", () => {
    const detail = fixtureDetailed();
    if (detail.mode !== "detailed" || !detail.holes.h01)
      throw new Error("Expected a full card.");
    const holes = {
      ...detail.holes,
      h01: { ...detail.holes.h01, putts: 0, penaltyStrokes: 0 },
    };
    const round = practiceRound(1, { ...detail, holes });
    const metrics = golfMetrics([round], practiceSelection);
    expect(metrics.fir).toMatchObject({
      value: 100,
      numerator: 14,
      denominator: 14,
    });
    expect(metrics.penaltiesPerRound).toMatchObject({
      value: 0,
      coverageCount: 1,
    });
    expect(metrics.puttsPerRound).toMatchObject({
      value: 34,
      coverageCount: 1,
    });
    expect(metrics.distribution).toEqual({
      counts: { birdiesOrBetter: 0, pars: 14, bogeys: 4, doublesOrWorse: 0 },
      scoredHoles: 18,
      eligibleHoles: 18,
    });
    const missFree = practiceRound(2, {
      mode: "quick",
      reportedGross: 69,
      counts: {
        ...emptyQuickCounts,
        girHits: 18,
        girRecordedHoles: 18,
        scrambleSuccesses: 0,
        scrambleOpportunities: 0,
      },
    });
    expect(golfMetrics([missFree], practiceSelection).scrambling).toMatchObject(
      { value: null, numerator: 0, denominator: 0 },
    );
  });

  it("preserves official scores when details mismatch or are malformed", () => {
    const first = rawOfficial(1, 76, "completed", scoreOnlyDetail(75));
    const second = rawOfficial(2, 74, "completed", fixtureDetailed());
    const time = Timestamp.fromMillis(stamp);
    const secondId = officialRoundId(
      second.eventId,
      second.eventRoundId,
      playerId,
    );
    const corrupt = firestoreRound(secondId, {
      ...second,
      createdAt: time,
      updatedAt: time,
      resultUpdatedAt: time,
      detailUpdatedAt: "invalid-timestamp",
      result: { ...second.result, confirmedAt: time },
    });
    const firstId = officialRoundId(
      first.eventId,
      first.eventRoundId,
      playerId,
    );
    const mismatch = decodeRound(firstId, first);
    const matchingDetail = decodeRound(firstId, {
      ...first,
      detail: fixtureDetailed(),
    });
    const others = [
      rawOfficial(3, null, "pending", scoreOnlyDetail(75)),
      rawOfficial(4, null, "dq", scoreOnlyDetail(74)),
      rawOfficial(5, null, "dns", scoreOnlyDetail(74)),
      rawOfficial(6, null, "wd", scoreOnlyDetail(74)),
      rawOfficial(7, null, "cancelled", scoreOnlyDetail(74)),
      rawOfficial(8, 70, "completed", scoreOnlyDetail(70)),
    ].map((round) =>
      decodeRound(
        officialRoundId(round.eventId, round.eventRoundId, playerId),
        round,
      ),
    );
    const selection = {
      ...practiceSelection,
      kind: "tournament",
      eligibleEventRoundIds: new Set([
        "slot-1",
        "slot-2",
        "slot-3",
        "slot-4",
        "slot-5",
        "slot-6",
        "slot-7",
      ]),
    } as const;
    expect(firstId).not.toBe(secondId);
    expect(() => decodeRound(secondId, first)).toThrow();
    const metrics = golfMetrics([corrupt, mismatch, ...others], selection);
    expect(metrics.trend.map((round) => round.id)).toEqual([firstId, secondId]);
    expect(metrics.scoringAverage.value).toBe(75);
    expect(metrics.excludedDetail).toEqual({ mismatch: 1, invalid: 1 });
    expect(metrics.gir.value).toBeNull();
    expect(
      golfMetrics([matchingDetail], selection).normalizedMean.value,
    ).toBeCloseTo((113 / 138) * (76 - 73.5));
    expect(golfMetrics([matchingDetail], selection).gir.value).toBeCloseTo(
      (100 * 14) / 18,
    );
  });

  it("uses nonoverlapping five-round windows and a minimum of eight for consistency", () => {
    const rounds = Array.from({ length: 10 }, (_, index) =>
      practiceRound(index, scoreOnlyDetail(index < 5 ? 80 : 72)),
    );
    const metrics = golfMetrics(rounds, practiceSelection);
    expect(metrics.improvement).toEqual({
      value: 8,
      earlier: 80,
      recent: 72,
      roundsPerPeriod: 5,
    });
    expect(metrics.normalizedImprovement?.value).toBeCloseTo((113 * 8) / 138);
    expect(metrics.consistency.value).toBeCloseTo((113 * 4) / 138);
    const short = golfMetrics(rounds.slice(0, 7), practiceSelection);
    expect(short.improvement).toBeNull();
    expect(short.consistency).toEqual({ value: null, coverageCount: 7 });
    expect(equalPlayerMean([70, 80, null], "strokes")).toMatchObject({
      value: 75,
      eligibleCount: 3,
      coverageCount: 2,
    });
  });
});
