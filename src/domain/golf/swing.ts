// Times are whole milliseconds on this file's presentation timeline.
export const swingPoints = ["start", "top", "delivery", "impact"] as const;
export type SwingPoint = (typeof swingPoints)[number];
export type SwingMarks = Record<SwingPoint, number>;

export function orderedMarks(
  times: readonly number[],
  duration: number,
): SwingMarks | null {
  const [start, top, delivery, impact] = times;
  if (
    !Number.isSafeInteger(duration) ||
    times.length !== 4 ||
    start === undefined ||
    top === undefined ||
    delivery === undefined ||
    impact === undefined ||
    !times.every(Number.isSafeInteger) ||
    !(
      0 <= start &&
      start < top &&
      top < delivery &&
      delivery < impact &&
      impact < duration
    )
  )
    return null;
  return { start, top, delivery, impact };
}

export function timing(m: SwingMarks) {
  const back = m.top - m.start;
  const down = m.impact - m.top;
  return { back, down, ratio: back / down };
}

// The output is a position in B, never a measurement of B's tempo.
export function pairedTime(
  time: number,
  a: SwingMarks,
  b: SwingMarks,
  duration: number,
) {
  if (time <= a.start) return Math.max(0, b.start + time - a.start);
  let from: SwingPoint = "start";
  for (const to of swingPoints.slice(1)) {
    if (time <= a[to]) {
      const fraction = (time - a[from]) / (a[to] - a[from]);
      return Math.round(b[from] + fraction * (b[to] - b[from]));
    }
    from = to;
  }
  return Math.min(duration - 1, b.impact + time - a.impact);
}

type ReferenceMarks = Omit<SwingMarks, "start"> & { start: number | null };

// Match the phase, not the speed of the broadcast or slow-motion edit.
// Extend the matched rate through setup and the finish until footage runs out.
export function referencePosition(
  time: number,
  a: SwingMarks,
  { marks: b, duration }: { marks: ReferenceMarks; duration: number },
) {
  if (b.start === null && time < a.top) {
    return { time: b.top, rate: 0, waiting: true };
  }
  const [from, to, offset, length] =
    time < a.top && b.start !== null
      ? [a.start, a.top, b.start, b.top - b.start]
      : time < a.delivery
        ? [a.top, a.delivery, b.top, b.delivery - b.top]
        : [a.delivery, a.impact, b.delivery, b.impact - b.delivery];
  const rate = length / (to - from);
  const position = Math.round(offset + (time - from) * rate);
  return {
    time: Math.max(0, Math.min(position, duration - 1)),
    rate: position < 0 || position >= duration ? 0 : rate,
    waiting: false,
  };
}

export function timingDifference(a: SwingMarks, b: SwingMarks) {
  const sections = [
    { from: "start", to: "top", name: "Takeaway to top" },
    { from: "top", to: "delivery", name: "Top to delivery" },
    { from: "delivery", to: "impact", name: "Delivery to impact" },
  ] as const;
  return sections
    .map((section) => ({
      ...section,
      delta:
        a[section.to] - a[section.from] - (b[section.to] - b[section.from]),
    }))
    .reduce((largest, current) =>
      Math.abs(current.delta) > Math.abs(largest.delta) ? current : largest,
    );
}
