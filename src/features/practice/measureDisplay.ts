import type { Metric } from "../../domain/golf/metrics";

export const shortGameMeasures = [
  "upAndDown",
  "proximity100",
  "threeOrBetter160",
] as const;
export type ShortGameMeasure = (typeof shortGameMeasures)[number];

export const shortGameLabels = {
  upAndDown: "Up-and-downs",
  proximity100: "100-yard proximity",
  threeOrBetter160: "3 or better inside 160 yards",
} satisfies Record<ShortGameMeasure, string>;

export function formatMetric(metric: Metric) {
  if (metric.value === null) return "—";
  const suffix =
    metric.unit === "percent" ? "%" : metric.unit === "feet" ? " ft" : "";
  return metric.value.toFixed(1) + suffix;
}

export function shortGameCoverage(metric: Metric) {
  if (metric.value === null) return "Unrecorded";
  return metric.unit === "feet"
    ? `${metric.coverageCount} recorded ${metric.coverageCount === 1 ? "shot" : "shots"}`
    : `${metric.numerator} of ${metric.denominator} ${metric.denominator === 1 ? "chance" : "chances"}`;
}
