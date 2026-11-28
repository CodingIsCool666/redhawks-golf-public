// Evidence from a single exposure. Use pixel-space slope (not normalized x/y)
// and fractions of frame height for the length and midpoint.
export type ShaftReading = {
  slope: number;
  height: number;
  length: number;
  tip: boolean;
};
type Sample = { to: number; shaft?: ShaftReading };

export function parallelShaft(
  samples: readonly Sample[],
  top: number,
  impact: number,
) {
  const down = impact - top;
  if (down <= 1) return null;
  const candidates = samples.flatMap(({ to, shaft }) => {
    const phase = (to - top) / down;
    if (
      !shaft ||
      phase < 0.42 ||
      phase > 0.96 ||
      shaft.height < 0.32 ||
      shaft.height > 0.69 ||
      shaft.length < 0.095 ||
      !Number.isFinite(shaft.slope) ||
      Math.abs(shaft.slope) > 1.5
    )
      return [];
    return [{ ...shaft, ms: to, phase }];
  });
  let best: { ms: number; rank: number } | null = null;
  for (const p of candidates) {
    const angle = Math.abs(Math.atan(p.slope));
    if (angle > Math.PI / 13) continue;
    // Reject static rails, sleeves and the horizontal club at the top.
    // Either a distinct head or a nearby, rotating shaft must support the line.
    const neighbors = candidates.filter((q) => {
      const gap = q.ms - p.ms;
      return (
        gap !== 0 &&
        Math.abs(gap) <= Math.min(165, down * 0.31) &&
        Math.abs(q.height - p.height) < 0.19 &&
        (q.height - p.height) * Math.sign(gap) > -0.045 &&
        Math.abs(q.slope - p.slope) > 0.13 &&
        Math.abs(q.slope - p.slope) < 1.65
      );
    });
    // A near-horizontal sleeve or belt can cross the shaft at the same
    // instant. Prefer a long line rotating through level on both sides.
    const before = neighbors.filter((q) => q.ms < p.ms).at(-1);
    const after = neighbors.find((q) => q.ms > p.ms);
    const crossing = before && after && before.slope * after.slope < 0;
    if (
      !p.tip &&
      p.length < 0.125 &&
      (!crossing || p.length < Math.min(before.length, after.length) * 0.6)
    )
      continue;
    if (
      !neighbors.length &&
      (!p.tip || p.length < 0.12 || p.phase < 0.52 || angle > 0.16)
    )
      continue;
    const rank =
      angle +
      Math.abs(p.phase - 0.78) * 0.08 -
      (crossing ? 0.05 : 0) -
      Math.min(0.25, p.length) * 0.05;
    if (!best || rank < best.rank) best = { ms: p.ms, rank };
  }
  // Seek just inside the selected frame, never interpolate a nonexistent exposure.
  return best ? Math.min(impact - 1, best.ms + 1) : null;
}

// Pointing into the camera, a level club can look like a tiny segment.
// A short projection between two longer, descending readings gives a
// better estimate than the swing clock alone. Never call this a sighting.
export function foreshortenedDelivery(
  samples: readonly Sample[],
  top: number,
  impact: number,
) {
  const down = impact - top;
  const readings = samples.flatMap(({ shaft, to }) =>
    shaft && to > top && to < impact ? [{ ...shaft, to }] : [],
  );
  let best: { to: number; rank: number } | null = null;
  for (const p of readings) {
    const phase = (p.to - top) / down;
    if (
      phase < 0.6 ||
      phase > 0.94 ||
      p.height < 0.36 ||
      p.height > 0.57 ||
      p.length > 0.15
    )
      continue;
    const longer = readings.filter(
      (q) => q.length >= 1.35 * p.length && Math.abs(q.to - p.to) < down * 0.25,
    );
    if (
      !longer.some((q) => q.to < p.to && q.height < p.height - 0.03) ||
      !longer.some((q) => q.to > p.to && q.height > p.height + 0.04)
    )
      continue;
    const rank = p.length + Math.abs(phase - 0.82) * 0.16;
    if (!best || rank < best.rank) best = { to: p.to, rank };
  }
  return best ? Math.min(impact - 1, best.to + 1) : null;
}

// Use a small, ordered set of actual exposures around the downswing.
// The first sample provides a background for motion subtraction.
export function deliveryFrames(
  clock: readonly number[],
  top: number,
  impact: number,
) {
  const start = top + (impact - top) * 0.34;
  const ts = clock.filter((t) => t >= start && t < impact);
  if (ts.length <= 20) return ts;
  return Array.from(
    { length: 20 },
    (_, i) => ts[Math.round((i * (ts.length - 1)) / 19)]!,
  );
}
