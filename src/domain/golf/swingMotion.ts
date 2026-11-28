import {
  foreshortenedDelivery,
  parallelShaft,
  type ShaftReading,
} from "./delivery";
import type { ClubFrame } from "./clubhead";
import { orderedMarks, type SwingMarks } from "./swing.ts";

// One small summary per decoded interval. The camera need not put the
// player in the horizontal center. Ignore changes explained by a one-pixel
// camera shift, cap brightness changes and discount shadows under the feet.
export type MotionSample = {
  shaft?: ShaftReading;
  head?: { x: number; y: number };
  from: number;
  to: number;
  high: number;
  middle: number;
  low: number;
};

export function measureMotion(
  frame: ClubFrame,
  previous: Uint8Array,
  from: number,
  to: number,
): MotionSample {
  const { gray, width, height } = frame;
  let high = 0,
    middle = 0,
    low = 0;
  const size = width * height;
  const across = 8;
  const rows = 18;
  const energy = new Float32Array(across * rows);
  const ground = Math.round(0.79 * height) * width;
  for (let i = width + 1; i < ground; i++) {
    const p = gray[i] ?? 0;
    const old = previous[i] ?? 0;
    if (Math.abs(p - old) < 18) continue;
    const left = previous[i - 1] ?? 0,
      right = previous[i + 1] ?? 0;
    const up = previous[i - width] ?? 0,
      down = previous[i + width] ?? 0;
    const ul = previous[i - width - 1] ?? 0,
      ur = previous[i - width + 1] ?? 0,
      dl = previous[i + width - 1] ?? 0,
      dr = previous[i + width + 1] ?? 0;
    const change =
      p > old
        ? p - Math.max(old, left, right, up, down, ul, ur, dl, dr)
        : Math.min(old, left, right, up, down, ul, ur, dl, dr) - p;
    if (change < 12) continue;
    const tile =
      Math.floor((i / size) * rows) * across +
      Math.floor(((i % width) / width) * across);
    energy[tile] = (energy[tile] ?? 0) + Math.min(change, 55);
  }
  // Handheld drift changes grass and trees across the whole row. Suppress
  // that shared noise without masking a swing at either edge of the frame.
  for (let y = 0; y < rows; y++) {
    const row = energy.subarray(y * across, (y + 1) * across);
    const noise = (row.sort()[3] ?? 0) * 1.6;
    for (const value of row) {
      const amount = Math.max(0, value - noise);
      if (y < 7) high += amount;
      else if (y < 9) middle += amount;
      else low += amount * (y < 12 ? 1 : 0.25);
    }
  }
  const scale = 10000 / (size * 55);
  return {
    from,
    to,
    high: high * scale,
    middle: middle * scale,
    low: low * scale,
  };
}

type Energy = { high: number; middle: number; low: number; total: number };

function timeline(samples: MotionSample[], duration: number) {
  // Integrate over actual media time. Dropped frames, repeated frames and
  // different capture rates must not stretch one part of the swing.
  const bins = Array.from({ length: Math.ceil(duration * 0.03) }, () => ({
    high: 0,
    middle: 0,
    low: 0,
    total: 0,
  }));
  const step = duration / bins.length;
  for (const s of samples) {
    if (s.to <= s.from || s.from < 0 || s.to > duration || s.to - s.from > 180)
      continue;
    for (let i = Math.floor(s.from / step); i * step < s.to; i++) {
      const bin = bins[i];
      if (!bin) break;
      const portion =
        (Math.min(s.to, (i + 1) * step) - Math.max(s.from, i * step)) /
        (s.to - s.from);
      bin.high += s.high * portion;
      bin.middle += s.middle * portion;
      bin.low += s.low * portion;
      bin.total = bin.high + bin.middle + bin.low;
    }
  }
  return { step, bins };
}

function mean(bins: Energy[], i: number, radius: number) {
  const avg = { high: 0, middle: 0, low: 0, total: 0 };
  const before = Math.max(0, i - radius),
    after = Math.min(i + radius, bins.length - 1);
  for (let k = before; k <= after; k++) {
    const item = bins[k];
    if (!item) continue;
    avg.high += item.high;
    avg.middle += item.middle;
    avg.low += item.low;
    avg.total += item.total;
  }
  const count = Math.max(1, after - before + 1);
  return {
    high: avg.high / count,
    middle: avg.middle / count,
    low: avg.low / count,
    total: avg.total / count,
  };
}

// A projected shaft can look very short down the line. Look for motion
// descending through the hand-height band near delivery. When the blend
// is ambiguous, retain the phase estimate rather than claiming a contact.
function deliveryIndex(smooth: Energy[], top: number, impact: number) {
  const down = impact - top;
  const estimate = impact - Math.max(1, Math.round(down * 0.24));
  const radius = Math.max(1, Math.round(down * 0.12));
  for (
    let i = estimate - radius;
    i <= Math.min(impact - 1, estimate + radius);
    i++
  ) {
    const now = smooth[i],
      before = smooth[i - 1];
    if (!now || !before) continue;
    if (
      before.high > before.middle &&
      now.middle >= now.high &&
      now.middle > now.low &&
      now.middle > before.middle &&
      now.high < before.high
    )
      return i;
  }
  return estimate;
}

// Look for a reversal high in the frame followed by a sweep through the
// hitting area and a rising finish. Try several downswing lengths so a
// slowed clip does not get mistaken for several normal-speed swings.
export type MotionAnalysis = {
  motion: number[];
  marks: SwingMarks | null;
  parallel?: boolean;
  missingStart?: boolean;
  // Window for an independent grip check when the motion-only pass
  // is ambiguous. A candidate alone is never shown as a checkpoint.
  candidate?: SwingMarks;
  heads?: { x: number; y: number; ms: number }[];
};
export function analyzeMotion(
  samples: MotionSample[],
  duration: number,
): MotionAnalysis {
  if (
    !Number.isSafeInteger(duration) ||
    duration < 600 ||
    duration > 30000 ||
    samples.length < 12
  )
    return { motion: [], marks: null };
  const { step, bins } = timeline(samples, duration);
  const smooth = bins.map((_, i) => mean(bins, i, 1));
  const motion = smooth.map((b) => b.total);
  let possible: SwingMarks | null = null;
  let candidateScore = 0;
  const heads = samples.flatMap((s) =>
    s.head ? [{ ms: s.to, ...s.head }] : [],
  );
  let best = 0,
    marks: SwingMarks | null = null;
  let partial: SwingMarks | null = null,
    partialScore = 0;
  // Changes belong to the arriving frame. Seek just inside it so browser
  // rounding does not select the preceding exposure.
  const ms = (i: number) => Math.round((i + 1.2) * step);
  for (const [top, turn] of smooth.entries()) {
    if (
      top < 8 ||
      turn.total > (motion[top - 1] ?? 0) ||
      turn.total > (motion[top + 1] ?? 0)
    )
      continue;
    for (let down = 5; down <= 85 && top + down * 1.55 < bins.length; down++) {
      const impact = top + down;
      const radius = Math.max(1, Math.round(down * 0.11));
      const hit = mean(bins, impact, radius);
      const strike = hit.low + hit.middle * 0.26;
      if (hit.low < 0.5 || strike < 0.85 || strike < hit.high * 0.43) continue;
      const reach = Math.round(down * 0.46);
      const lift = mean(bins, top - down, Math.round(down * 0.72));
      const drop = mean(bins, top + reach, Math.round(reach * 0.55));
      const finish = mean(
        bins,
        impact + Math.round(down * 0.85),
        Math.round(down * 0.43),
      );
      const peak = Math.min(lift.total, drop.total);
      if (
        peak > 1 &&
        turn.total < peak &&
        lift.high > 1 &&
        drop.high > 1 &&
        finish.high > 1 &&
        hit.low > drop.low &&
        hit.low > finish.low &&
        strike > 1.5
      ) {
        const strength =
          strike *
          Math.min(lift.high, drop.high, finish.high) *
          (1 - turn.total / peak);
        if (strength > candidateScore) {
          candidateScore = strength;
          possible = orderedMarks(
            [
              ms(Math.max(0, top - 3 * down)),
              ms(top),
              ms(deliveryIndex(smooth, top, impact)),
              ms(impact),
            ],
            duration,
          );
        }
      }
      if (
        peak < 1 ||
        turn.total > peak * 0.88 ||
        lift.high < lift.total * 0.32 ||
        finish.high < finish.total * 0.26 ||
        drop.high < drop.total * 0.24
      )
        continue;
      const contrast = strike - 0.5 * (lift.low + drop.low + finish.low);
      if (
        hit.low < drop.low * 1.3 ||
        hit.low < finish.low ||
        hit.middle + hit.low < finish.middle + finish.low
      )
        continue;
      if (contrast <= 0 || Math.min(lift.high, drop.high, finish.high) < 0.7)
        continue;
      const score =
        contrast *
        Math.cbrt(lift.high * drop.high * finish.high) *
        (1 - turn.total / peak);
      if (score <= best) continue;
      const first = Math.max(0, top - down * 6);
      let start = Math.max(first, top - down);
      // A handheld phone rarely has zero activity at address. Estimate
      // the local noise floor before searching back to the first move.
      const early = motion
        .slice(first, Math.max(first, top - 2 * down))
        .sort((a, b) => a - b);
      const floor = early[Math.floor(early.length * 0.2)] ?? 0;
      const quiet = lift.total * 0.08 + Math.min(lift.total * 0.25, floor);
      while (
        start > first &&
        ((motion[start] ?? 0) > quiet || (motion[start - 1] ?? 0) > quiet)
      )
        start--;
      if (top - start < Math.max(7, down * 1.2)) continue;
      const setup = mean(
        bins,
        start + Math.round((top - start) * 0.14),
        Math.floor((top - start) * 0.12),
      );
      const missedSetup = setup.low < 0.3 || setup.low < setup.high * 0.5;
      const candidate = orderedMarks(
        [
          ms(start),
          ms(top),
          ms(deliveryIndex(smooth, top, impact)),
          ms(impact),
        ],
        duration,
      );
      if (missedSetup) {
        // A trimmed or still takeaway can be the only missing position.
        if (
          candidate &&
          score > partialScore &&
          strike > 2 &&
          lift.high > 1.8 &&
          turn.total < peak * 0.55
        ) {
          partial = candidate;
          partialScore = score;
        }
        continue;
      }
      if (candidate) {
        marks = candidate;
        best = score;
      }
    }
  }
  const chosen = marks ?? partial;
  if (!chosen)
    return possible
      ? { motion, marks: null, candidate: possible, heads }
      : { motion, marks: null };
  const delivery = parallelShaft(samples, chosen.top, chosen.impact);
  const frame =
    delivery ?? foreshortenedDelivery(samples, chosen.top, chosen.impact);
  return {
    motion,
    heads,
    marks: frame === null ? chosen : { ...chosen, delivery: frame },
    parallel: delivery !== null,
    missingStart: !marks,
  };
}
