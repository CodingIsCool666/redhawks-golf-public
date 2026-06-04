import type { CourseSnapshot } from "./course";
import type {
  ActiveRound,
  PracticeDetail,
  RoundRecord,
  ShortGameObservation,
} from "./round";
import { holeKey } from "./values";

export type Metric = {
  value: number | null;
  numerator: number | null;
  denominator: number;
  eligibleCount: number | null;
  coverageCount: number;
  unit: "strokes" | "percent" | "players" | "feet";
};

type Selection = {
  seasonId: string;
  length: 9 | 18;
  playerIds?: ReadonlySet<string>;
  from?: string;
  through?: string;
} & (
  | { kind: "practice" }
  | {
      kind: "tournament" | "qualifier";
      eligibleEventRoundIds: ReadonlySet<string>;
    }
);
type CompletedRound = ActiveRound & {
  result: { outcome: "completed"; grossScore: number };
};

function compareText(a: string, b: string): number {
  return a === b ? 0 : a < b ? -1 : 1;
}

type RoundOrder = Pick<ActiveRound, "playedOn" | "eventSequence" | "id">;

export function compareRoundOrder(a: RoundOrder, b: RoundOrder): number {
  return (
    compareText(a.playedOn, b.playedOn) ||
    (a.eventSequence ?? 0) - (b.eventSequence ?? 0) ||
    compareText(a.id, b.id)
  );
}

export function selectCompletedRounds(
  records: readonly RoundRecord[],
  selection: Selection,
): CompletedRound[] {
  return records
    .filter(
      (round): round is CompletedRound =>
        round.recordState === "active" &&
        round.result.outcome === "completed" &&
        round.result.grossScore !== null &&
        round.seasonId === selection.seasonId &&
        round.kind === selection.kind &&
        round.courseSnapshot.length === selection.length &&
        (!selection.playerIds || selection.playerIds.has(round.playerId)) &&
        (!selection.from || round.playedOn >= selection.from) &&
        (!selection.through || round.playedOn <= selection.through) &&
        (selection.kind === "practice" ||
          (round.eventRoundId !== null &&
            selection.eligibleEventRoundIds.has(round.eventRoundId))),
    )
    .sort(compareRoundOrder);
}

type Pair = { value: number; coverage: number };
type Distribution = {
  birdiesOrBetter: number;
  pars: number;
  bogeys: number;
  doublesOrWorse: number;
};
const emptyDistribution = (): Distribution => ({
  birdiesOrBetter: 0,
  pars: 0,
  bogeys: 0,
  doublesOrWorse: 0,
});

type Sample = {
  fir: Pair | null;
  gir: Pair | null;
  putts: Pair | null;
  threePutts: Pair | null;
  scrambling: Pair | null;
  penalties: Pair | null;
  distribution: Distribution;
};
type PairKey = Exclude<keyof Sample, "distribution">;

function pair(value: number | null, coverage: number | null): Pair | null {
  return value === null || coverage === null ? null : { value, coverage };
}

function emptySample(): Sample {
  return {
    fir: null,
    gir: null,
    putts: null,
    threePutts: null,
    scrambling: null,
    penalties: null,
    distribution: emptyDistribution(),
  };
}

function eligibleScorecard(round: CompletedRound): PracticeDetail | null {
  if (round.kind === "practice") return round.detail;
  const { supplemental } = round;
  return supplemental.status === "matches" &&
    supplemental.detail.mode !== "none"
    ? supplemental.detail
    : null;
}

function scorecardSample(
  detail: PracticeDetail | null,
  snapshot: CourseSnapshot,
): Sample {
  if (detail === null) return emptySample();
  if (detail.mode === "quick") {
    const c = detail.counts;
    return {
      fir: pair(c.firHits, c.firOpportunities),
      gir: pair(c.girHits, c.girRecordedHoles),
      putts: pair(c.putts, c.puttingRecordedHoles),
      threePutts: pair(c.threePuttHoles, c.threePuttRecordedHoles),
      scrambling: pair(c.scrambleSuccesses, c.scrambleOpportunities),
      penalties: pair(c.penalties, c.penaltyRecordedHoles),
      distribution: emptyDistribution(),
    };
  }
  const sample = emptySample();
  const add = (key: PairKey, contribution: number) => {
    const previous = sample[key] ?? { value: 0, coverage: 0 };
    sample[key] = {
      value: previous.value + contribution,
      coverage: previous.coverage + 1,
    };
  };
  for (const number of snapshot.holeNumbers) {
    const key = holeKey(number);
    const hole = detail.holes[key];
    const par = snapshot.pars?.[key];
    if (!hole || par === undefined) continue;
    if (hole.fairway === "hit" || hole.fairway === "miss")
      add("fir", Number(hole.fairway === "hit"));
    if (hole.gir !== null) add("gir", Number(hole.gir));
    if (hole.gir === false) add("scrambling", Number(hole.strokes <= par));
    if (hole.putts !== null) {
      add("putts", hole.putts);
      add("threePutts", Number(hole.putts >= 3));
    }
    if (hole.penaltyStrokes !== null) add("penalties", hole.penaltyStrokes);
    const relative = hole.strokes - par;
    if (relative < 0) sample.distribution.birdiesOrBetter += 1;
    else if (relative === 0) sample.distribution.pars += 1;
    else if (relative === 1) sample.distribution.bogeys += 1;
    else sample.distribution.doublesOrWorse += 1;
  }
  return sample;
}

function ratio(
  samples: Sample[],
  key: PairKey,
  eligibleCount: number | null,
): Metric {
  const recorded = samples.flatMap((sample) => sample[key] ?? []);
  const numerator = recorded.reduce((sum, count) => sum + count.value, 0);
  const denominator = recorded.reduce((sum, count) => sum + count.coverage, 0);
  return {
    value: denominator > 0 ? (100 * numerator) / denominator : null,
    numerator: recorded.length === 0 ? null : numerator,
    denominator,
    eligibleCount,
    coverageCount: denominator,
    unit: "percent",
  };
}

function average(
  values: readonly number[],
  eligibleCount: number | null,
  unit: Metric["unit"] = "strokes",
): Metric {
  const numerator = values.reduce((sum, value) => sum + value, 0);
  return {
    value: values.length > 0 ? numerator / values.length : null,
    numerator: values.length > 0 ? numerator : null,
    denominator: values.length,
    eligibleCount,
    coverageCount: values.length,
    unit,
  };
}

export function shortGameMetrics(
  observations: readonly ShortGameObservation[],
) {
  function successRate(values: number[]) {
    const metric = average(values, null, "percent");
    return {
      ...metric,
      value: metric.value === null ? null : metric.value * 100,
    };
  }
  return {
    upAndDown: successRate(
      observations.flatMap(({ upAndDown }) =>
        upAndDown === null ? [] : [Number(upAndDown)],
      ),
    ),
    proximity100: average(
      observations.flatMap(({ proximityFeet }) => proximityFeet ?? []),
      null,
      "feet",
    ),
    threeOrBetter160: successRate(
      observations.flatMap(({ strokesInside160 }) =>
        strokesInside160 === null ? [] : [Number(strokesInside160 <= 3)],
      ),
    ),
  };
}

export function equalPlayerMean(
  values: readonly (number | null)[],
  unit: Metric["unit"],
): Metric {
  return average(
    values.filter((value) => value !== null),
    values.length,
    unit,
  );
}

export function normalizedTenthsFraction(
  { length, courseRatingTenths, slopeRating }: CourseSnapshot,
  grossScore: number,
) {
  return length === 18 && courseRatingTenths !== null && slopeRating !== null
    ? {
        numerator: 113 * (10 * grossScore - courseRatingTenths),
        denominator: slopeRating,
      }
    : null;
}

export function normalizedScore(round: CompletedRound): number | null {
  const value = normalizedTenthsFraction(
    round.courseSnapshot,
    round.result.grossScore,
  );
  return value ? value.numerator / (10 * value.denominator) : null;
}

function improvement(values: number[]) {
  if (values.length < 10) return null;
  const earlier = average(values.slice(-10, -5), 5).value;
  const recent = average(values.slice(-5), 5).value;
  return earlier === null || recent === null
    ? null
    : { value: earlier - recent, earlier, recent, roundsPerPeriod: 5 };
}

export function golfMetrics(
  records: readonly RoundRecord[],
  selection: Selection,
) {
  const rounds = selectCompletedRounds(records, selection);
  const cards = rounds.map(eligibleScorecard);
  const samples = rounds.map((round, index) =>
    scorecardSample(cards[index] ?? null, round.courseSnapshot),
  );
  const shortGame = cards.map((card) => Object.values(card?.shortGame ?? {}));
  const eligibleHoles = rounds.length * selection.length;
  const firEligible = rounds.every(
    (round) => round.courseSnapshot.pars !== null,
  )
    ? rounds.reduce(
        (sum, round) =>
          sum +
          Object.values(round.courseSnapshot.pars ?? {}).filter(
            (par) => par !== 3,
          ).length,
        0,
      )
    : null;
  const scrambleEligible = samples.every(
    (sample) => sample.gir?.coverage === selection.length,
  )
    ? samples.reduce(
        (sum, sample) => sum + selection.length - (sample.gir?.value ?? 0),
        0,
      )
    : null;
  const gross = rounds.map((round) => round.result.grossScore);
  const normalized = rounds
    .map(normalizedScore)
    .filter((value) => value !== null);
  const best =
    gross.length > 0
      ? gross.reduce(
          (lowest, score) => Math.min(lowest, score),
          gross[0] ?? Infinity,
        )
      : null;
  const fullRounds = (key: "putts" | "penalties") =>
    samples.flatMap((sample) =>
      sample[key]?.coverage === selection.length ? sample[key].value : [],
    );
  const distribution = emptyDistribution();
  for (const sample of samples) {
    distribution.birdiesOrBetter += sample.distribution.birdiesOrBetter;
    distribution.pars += sample.distribution.pars;
    distribution.bogeys += sample.distribution.bogeys;
    distribution.doublesOrWorse += sample.distribution.doublesOrWorse;
  }
  const scoredHoles = Object.values(distribution).reduce(
    (sum, value) => sum + value,
    0,
  );
  const normalizedMean = average(normalized, rounds.length);
  const mean = normalizedMean.value;
  const consistency =
    normalized.length >= 8 && mean !== null
      ? Math.sqrt(
          normalized.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
            normalized.length,
        )
      : null;
  return {
    roundCount: rounds.length,
    excludedDetail: {
      invalid: rounds.filter(
        (round) =>
          round.kind !== "practice" && round.supplemental.status === "invalid",
      ).length,
      mismatch: rounds.filter(
        (round) =>
          round.kind !== "practice" && round.supplemental.status === "mismatch",
      ).length,
    },
    scoringAverage: average(gross, rounds.length),
    scoringToPar: average(
      rounds.flatMap((round) =>
        round.courseSnapshot.parTotal === null
          ? []
          : round.result.grossScore - round.courseSnapshot.parTotal,
      ),
      rounds.length,
    ),
    bestRounds: rounds
      .filter((round) => round.result.grossScore === best)
      .map((round) => ({
        id: round.id,
        date: round.playedOn,
        courseName: round.courseSnapshot.courseName,
        gross: round.result.grossScore,
      })),
    normalizedMean,
    fir: ratio(samples, "fir", firEligible),
    gir: ratio(samples, "gir", eligibleHoles),
    puttsPerRound: average(fullRounds("putts"), rounds.length),
    threePuttRate: ratio(samples, "threePutts", eligibleHoles),
    scrambling: ratio(samples, "scrambling", scrambleEligible),
    penaltiesPerRound: average(fullRounds("penalties"), rounds.length),
    shortGame: shortGameMetrics(shortGame.flat()),
    shortGameTrend: rounds.map((round, index) => ({
      id: round.id,
      date: round.playedOn,
      metrics: shortGameMetrics(shortGame[index] ?? []),
    })),
    distribution: {
      counts: scoredHoles > 0 ? distribution : null,
      scoredHoles,
      eligibleHoles,
    },
    trend: rounds.map((round, index) => ({
      id: round.id,
      date: round.playedOn,
      score: round.result.grossScore,
      movingMean:
        index < 4 ? null : average(gross.slice(index - 4, index + 1), 5).value,
    })),
    improvement: improvement(gross),
    normalizedImprovement: improvement(normalized),
    consistency: { value: consistency, coverageCount: normalized.length },
  };
}
