import type { Shaft } from "./swingGuides";

type Frame = { width: number; height: number; data: Uint8ClampedArray };
type Spot = { x: number; y: number; size: number };
type Candidate = { shaft: Shaft; ballX: number; score: number };

// Look for small, isolated, near-white patches on the ground. Shoes, signs
// and spare balls are common, so a patch alone is never a suggestion.
function ballSpots({ width: w, height: h, data }: Frame) {
  const mask = new Uint8Array(w * h);
  const spots: Spot[] = [];
  const start = Math.floor(h * 0.53) * w;
  const end = Math.floor(h * 0.92) * w;
  for (let i = start; i < end; i++) {
    const r = data[4 * i] ?? 0;
    const g = data[4 * i + 1] ?? 0;
    const b = data[4 * i + 2] ?? 0;
    if (Math.min(r, g, b) > 151 && Math.max(r, g, b) - Math.min(r, g, b) < 62)
      mask[i] = 1;
  }
  const stack: number[] = [];
  for (let i = start; i < end; i++) {
    if (!mask[i]) continue;
    let left = i % w,
      right = left,
      bottom = 0,
      count = 0;
    const top = Math.floor(i / w);
    stack.push(i);
    mask[i] = 0;
    while (stack.length) {
      const p = stack.pop() ?? 0;
      count++;
      left = Math.min(left, p % w);
      right = Math.max(right, p % w);
      bottom = Math.max(bottom, Math.floor(p / w));
      for (const n of [p - 1, p + 1, p - w, p + w]) {
        if (mask[n]) {
          mask[n] = 0;
          stack.push(n);
        }
      }
    }
    const dx = right - left + 1,
      dy = bottom - top + 1;
    const size = Math.max(dx, dy);
    if (
      size >= Math.max(3, h * 0.007) &&
      size <= h * 0.032 &&
      Math.min(dx, dy) >= (size <= 4 ? 2 : 0.65 * size) &&
      count >= 0.5 * dx * dy &&
      left > w * 0.05 &&
      right < w * 0.95
    ) {
      spots.push({ x: (left + right) / 2, y: (top + bottom) / 2, size });
      if (spots.length > 48) return [];
    }
  }
  // Ignore dense clusters such as a practice basket and cap the work for
  // a busy frame. Prefer no suggestion to picking a ball arbitrarily.
  const isolated = spots.filter(
    (spot) =>
      spots.filter((p) => Math.hypot(p.x - spot.x, p.y - spot.y) < 0.06 * h)
        .length === 1,
  );
  return isolated.length <= 12 ? isolated : [];
}

// A shaft is a thin bright or dark stripe with contrast on BOTH sides.
// A single boundary like the edge of a trouser leg does not qualify.
function stripes({ width: w, height: h, data }: Frame) {
  const strength = new Uint8Array(w * h);
  const offset = 4 * Math.max(2, Math.round(h * 0.007));
  for (let i = Math.floor(0.25 * h) * w; i < Math.floor(0.92 * h) * w; i++) {
    let best = 0;
    for (let c = i * 4; c < i * 4 + 3; c++) {
      const middle = data[c] ?? 0;
      const a = middle - (data[c - offset] ?? 0);
      const b = middle - (data[c + offset] ?? 0);
      if (a * b > 0) best = Math.max(best, Math.min(Math.abs(a), Math.abs(b)));
    }
    strength[i] = best;
  }
  return strength;
}

function candidate(
  frame: Frame,
  strength: Uint8Array,
  ball: Spot,
  faceOn: boolean,
): Candidate | null {
  const { width: w, height: h } = frame;
  const bottom = Math.round(ball.y);
  const reach = Math.min(Math.ceil(h * 0.045), ball.size * 3);
  let best: Candidate | null = null;
  // Trace short rays upwards near the ball. Slopes of either sign allow
  // for mirrored footage and either playing hand. Stop at a gap in the stripe.
  for (let s = -70; s <= 70; s++) {
    const slope = s / 50;
    if (faceOn ? Math.abs(slope) > 0.45 : Math.abs(slope) < 0.32) continue;
    const scale = Math.hypot(1, slope);
    const limit = Math.ceil((0.33 * h) / scale);
    for (let x0 = Math.round(ball.x) - reach; x0 <= ball.x + reach; x0++) {
      if (Math.abs(x0 - ball.x) < ball.size * 0.65) continue;
      // Down the line the shaft meets the clubhead on the golfer's
      // side of the ball. Ignore glints along the middle of the shaft.
      if (!faceOn && (x0 - ball.x) * slope < 0) continue;
      let hits = 0,
        sum = 0,
        last = 0;
      for (let dy = ball.size; dy <= limit; dy++) {
        const x = Math.round(x0 + dy * slope);
        if (x < 5 || x > w - 6) break;
        const i = (bottom - dy) * w + x;
        const response = Math.max(
          strength[i] ?? 0,
          (strength[i - 1] ?? 0) * 0.8,
          (strength[i + 1] ?? 0) * 0.8,
        );
        if (response >= 24) {
          hits++;
          sum += Math.min(90, response);
          last = dy;
        } else if (dy - last > (last ? 0.015 * h : ball.size + 0.012 * h))
          break;
      }
      if (
        last * scale < Math.max(h * 0.135, ball.size * 10) ||
        hits < (last - ball.size + 1) * 0.78 ||
        sum / hits < 40
      )
        continue;
      const gripX = (x0 + last * slope) / w;
      const gripY = (bottom - last) / h;
      if (gripX < 0.18 || gripX > 0.82 || gripY < 0.32 || gripY > 0.7) continue;
      const score = sum * scale;
      // A reflection on the shaft can look like a ball. Reject stripes
      // that continue well below the candidate contact point.
      let below = 0;
      for (let dy = ball.size; dy < ball.size + 12; dy++) {
        const p = (bottom + dy) * w + Math.round(x0 - dy * slope);
        if (
          Math.max(
            strength[p - 1] ?? 0,
            strength[p] ?? 0,
            strength[p + 1] ?? 0,
          ) >= 24
        )
          below++;
      }
      if (below >= 9) continue;
      if (!best || score > best.score) {
        best = {
          score,
          ballX: ball.x / w,
          shaft: {
            club: { x: x0 / w, y: bottom / h },
            grip: { x: gripX, y: gripY },
          },
        };
      }
    }
  }
  return best;
}

// Suggestions describe a single setup frame. Never infer anatomy or motion.
export function findSetupLines(
  frame: Frame,
  faceOn: boolean,
): Omit<Candidate, "score"> | null {
  const { width, height, data } = frame;
  if (
    height < 180 ||
    height > 480 ||
    width < 100 ||
    width > 800 ||
    data.length !== width * height * 4
  )
    return null;
  const spots = ballSpots(frame);
  if (!spots.length) return null;
  const strength = stripes(frame);
  const matches: Candidate[] = [];
  for (const spot of spots) {
    const line = candidate(frame, strength, spot, faceOn);
    if (line) matches.push(line);
  }
  matches.sort((a, b) => b.score - a.score);
  const [best, other] = matches;
  if (!best || (other && other.score > best.score * 0.8)) return null;
  return { shaft: best.shaft, ballX: best.ballX };
}
