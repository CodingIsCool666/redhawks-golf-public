import { expect, it } from "vitest";
import { samplePracticeMetrics } from "../../src/features/preview/sampleScoring";

it("uses both nine-hole scorecards for sample coverage without adding the 18-hole total", () => {
  const stats = samplePracticeMetrics(9);
  expect(stats.scoringAverage.value).toBe(43);
  expect(stats.roundCount).toBe(2);
  expect(stats.shortGame.upAndDown).toMatchObject({
    numerator: 3,
    denominator: 6,
  });
  expect(stats.shortGame.proximity100).toMatchObject({
    value: 16,
    coverageCount: 5,
  });
  expect(stats.shortGame.threeOrBetter160).toMatchObject({
    numerator: 4,
    denominator: 7,
  });
  expect(stats.distribution.scoredHoles).toBe(9);
});

it("keeps unknown sample stats empty for a total-only round", () => {
  const stats = samplePracticeMetrics(18);
  expect(stats.scoringAverage.value).toBe(82);
  expect(stats.roundCount).toBe(1);
  expect(stats.shortGame.proximity100.value).toBeNull();
  expect(stats.distribution.scoredHoles).toBe(0);
});
