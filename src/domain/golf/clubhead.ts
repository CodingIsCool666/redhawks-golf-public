import type { ShaftReading } from "./delivery";
type Point = { x: number; y: number };
export type ClubFrame = { width: number; height: number; gray: Uint8Array };
type Tip = Point & { n: number; dx: number; dy: number };
type Line = { a: Point; b: Point; strength: number };

function ridge(mid: number, a: number, b: number) {
  return Math.max(0, mid - Math.max(a, b)) - Math.max(0, Math.min(a, b) - mid);
}

// Use the local range in the reference so minor camera shake and texture
// count less than a newly visible object.
function novelty(i: number, w: number, c: number, bg: Uint8Array) {
  let low = 255,
    high = 0;
  for (let r = i - w; r <= i + w; r += w) {
    const a = bg[r - 1] ?? 0,
      b = bg[r] ?? 0,
      d = bg[r + 1] ?? 0;
    low = Math.min(low, a, b, d);
    high = Math.max(high, a, b, d);
  }
  return Math.max(0, c - high, low - c);
}

// A shaft is narrow and contrasts with the background on both sides.
// Search both axes to cover everything from a level to an upright club.
function shaft(frame: ClubFrame, background: Uint8Array): Line | null {
  const { width: w, height: h, gray } = frame;
  const mask = new Int8Array(w * h);
  let seeds = 0;
  for (let i = 3 * w; i < (h - 3) * w; i++) {
    if (i % w < 3 || i % w >= w - 3) continue;
    const c = gray[i] ?? 0;
    if (Math.abs(c - (background[i] ?? 0)) < 9) continue;
    const v = ridge(c, gray[i - 3] ?? 0, gray[i + 3] ?? 0);
    const u = ridge(c, gray[i - 3 * w] ?? 0, gray[i + 3 * w] ?? 0);
    const peak = Math.abs(v) > Math.abs(u) ? v : u;
    if (Math.abs(peak) < 7 || (c - (background[i] ?? 0)) * peak < 0) continue;
    if (novelty(i, w, c, background) < 4) continue;
    mask[i] = Math.min(90, Math.max(-90, peak));
    seeds++;
  }
  // A busy frame is both expensive and ambiguous.
  if (seeds > Math.min(10000, 0.16 * w * h) || seeds < 24) return null;
  let best: Line | null = null;
  for (const vertical of [true, false]) {
    const rows = vertical ? h : w;
    const cols = vertical ? w : h;
    const dr = vertical ? w : 1,
      dc = vertical ? 1 : w;
    function at(row: number, col: number, sign: number) {
      if (col < 2 || col >= cols - 2 || row < 1 || row >= rows - 1) return 0;
      const i = row * dr + col * dc;
      return Math.max(
        0,
        sign * (mask[i] ?? 0),
        sign * 0.72 * (mask[i - dc] ?? 0),
        sign * 0.72 * (mask[i + dc] ?? 0),
      );
    }
    // A few spaced cross sections suffice. Check for a short, consistent
    // stripe before walking in both directions to find its endpoints.
    for (let r = 12; r < rows - 12; r += 7)
      for (let c = 3; c < cols - 3; c++) {
        const tone = Math.sign(mask[r * dr + c * dc] ?? 0);
        if (
          !tone ||
          novelty(r * dr + c * dc, w, gray[r * dr + c * dc] ?? 0, background) <
            10
        )
          continue;
        for (let step = -16; step <= 16; step++) {
          const slope = step / 16;
          const offset = Math.round(slope * 10);
          if (
            !at(r - 10, c - offset, tone) ||
            !at(r + 10, c + offset, tone) ||
            !at(r + 5, c + Math.round(slope * 5), tone)
          )
            continue;
          let first = r,
            last = r,
            hits = 1,
            weight = 0;
          for (const sign of [-1, 1]) {
            let gap = 0;
            for (let d = 1; d < h * 0.44; d++) {
              const row = r + d * sign,
                col = c + Math.round(d * sign * slope);
              const value = at(row, col, tone);
              if (value) {
                hits++;
                weight += value;
                gap = 0;
                if (sign === 1) last = row;
                else first = row;
              } else if (++gap > 5) break;
            }
          }
          const length = (last - first) * Math.sqrt(1 + slope * slope);
          if (
            length < h * 0.087 ||
            length > h * 0.46 ||
            hits < 0.6 * (last - first) ||
            weight / hits < 11
          )
            continue;
          const centerRow = (first + last) / 2,
            centerCol = c + (centerRow - r) * slope;
          // Reflections and shadows on the turf can outscore a foreshortened
          // shaft. Don't assume the player is horizontally centered.
          if ((vertical ? centerRow : centerCol) > h * 0.67) continue;
          const strength =
            ((length * hits) / (last - first)) * (1 + weight / hits / 110);
          if (best && strength <= best.strength) continue;
          let evidence = 0;
          for (let t = first; t <= last; t += 3) {
            const i = t * dr + (c + Math.round((t - r) * slope)) * dc;
            if (novelty(i, w, gray[i] ?? 0, background) > 7) evidence++;
          }
          if (evidence < 0.08 * (last - first)) continue;
          const start = c + (first - r) * slope,
            end = c + (last - r) * slope;
          best = {
            a: vertical ? { x: start, y: first } : { x: first, y: start },
            b: vertical ? { x: end, y: last } : { x: last, y: end },
            strength,
          };
        }
      }
  }
  return best;
}

function endOfClub(
  frame: ClubFrame,
  background: Uint8Array,
  tip: Point,
  base: Point,
) {
  const { width: w, height: h } = frame;
  if (
    base.x < 6 ||
    base.y < 5 ||
    base.x > w - 7 ||
    base.y > h - 5 ||
    tip.x < 5 ||
    tip.x > w - 6 ||
    tip.y < 5 ||
    tip.y > h * 0.91
  )
    return null;
  const length = Math.hypot(tip.x - base.x, tip.y - base.y);
  const dx = (tip.x - base.x) / length,
    dy = (tip.y - base.y) / length;
  // The hands move with the sleeve. At the other end, the shaft stops in
  // a relatively empty patch, sometimes with just a few pixels of iron.
  let near = 0;
  let ring = 0;
  for (let v = -16; v <= 16; v++)
    for (let u = -16; u <= 16; u++) {
      const radius = u * u + v * v;
      if (
        radius > 256 ||
        (u * dx + v * dy < 0 && Math.abs(u * dy - v * dx) < 2.2)
      )
        continue;
      const x = Math.round(tip.x) + u,
        y = Math.round(tip.y) + v;
      if (x < 1 || x >= w - 1 || y < 1 || y >= h - 1) continue;
      const i = y * w + x;
      if (novelty(i, w, frame.gray[i] ?? 0, background) <= 12) continue;
      if (radius < 49) near++;
      else ring++;
    }
  // A stripe can disappear against a band of trees, only to reappear on
  // the turf. Do not report the middle of that shaft as its head.
  if (length < h * 0.27) {
    let continuation = 0;
    for (let d = 12; d < h * 0.32 - length; d++) {
      const x = Math.round(tip.x + d * dx),
        y = Math.round(tip.y + d * dy);
      if (x < 5 || y < 5 || x >= w - 5 || y >= h - 5) break;
      for (let offset = -3; offset <= 3; offset++) {
        const i =
          (y + Math.round(offset * dx)) * w + x - Math.round(offset * dy);
        if (novelty(i, w, frame.gray[i] ?? 0, background) > 16) {
          continuation++;
          break;
        }
      }
      if (continuation >= 10) return null;
    }
  }
  const head = compactHead(frame, background, tip, dx, dy);
  // The stripe can end on the inner edge of a bright head. Accept a
  // tight cluster that accounts for the apparent spill into the ring.
  if (
    ring > Math.max(24, near * 0.7) &&
    (!head || head.n < (near + ring) * 0.8)
  )
    return null;
  if (head) return { ...head, ring };
  if (length < h * 0.16 || ring > 6 || near > 30 || near < 2) return null;
  return { ...tip, dx, dy, n: near, ring };
}

// Refine around the metal head. Exclude the thin shaft, and reject large
// moving regions such as a sleeve, or a line that runs out of the frame.
function compactHead(
  frame: ClubFrame,
  background: Uint8Array,
  tip: Point,
  dx: number,
  dy: number,
  searchRadius = 10,
): Tip | null {
  const { width: w, height: h, gray } = frame;
  let x0 = Math.round(tip.x + dx * 2),
    y0 = Math.round(tip.y + dy * 2);
  let radius = searchRadius;
  for (let round = 0; round <= 2; round++) {
    let sumX = 0,
      sumY = 0,
      n = 0,
      ring = 0,
      side = 0;
    for (let y = y0 - radius - 4; y <= y0 + radius + 4; y++)
      for (let x = x0 - radius - 4; x <= x0 + radius + 4; x++) {
        if (x < 1 || x >= w - 1 || y < 1 || y >= h - 1) continue;
        const i = y * w + x;
        const change = novelty(i, w, gray[i] ?? 0, background);
        if (change < 21) continue;
        // Background subtraction also highlights the spot the head just
        // left. Exclude that ghost when the current patch is featureless.
        if (
          x >= 8 &&
          x < w - 8 &&
          y >= 8 &&
          y < h - 8 &&
          Math.max(
            Math.abs(ridge(gray[i]!, gray[i - 8]!, gray[i + 8]!)),
            Math.abs(ridge(gray[i]!, gray[i - w * 8]!, gray[i + w * 8]!)),
          ) < 7
        )
          continue;
        const u = x - x0,
          v = y - y0;
        if (u * dx + v * dy < -5 && Math.abs(u * dy - v * dx) < 3) continue;
        if (u * u + v * v > radius * radius) {
          ring++;
          continue;
        }
        n++;
        sumX += x;
        sumY += y;
        if (Math.abs((x - tip.x) * dy - (y - tip.y) * dx) > 2) side++;
      }
    if (n < 7) return null;
    const x = sumX / n,
      y = sumY / n;
    if (round < 2) {
      radius = n > 95 ? 14 : 10;
      x0 = Math.round(x);
      y0 = Math.round(y);
      continue;
    }
    if (
      side < 3 ||
      ring > Math.max(12, n * 0.15) ||
      ring > 36 ||
      x < 6 ||
      x > w - 7
    )
      return null;
    if (n > 78 && ring > n * 0.12) return null;
    if (Math.hypot(x - tip.x, y - tip.y) > Math.max(14, searchRadius))
      return null;
    return { x, y, n, dx, dy };
  }
  return null;
}

// Return only a supported shaft tip. Do not extrapolate through the
// golfer's body, club blur, a competing tip or the edge of the recording.
function locateClubhead(
  frame: ClubFrame,
  background: Uint8Array,
  inspect?: (reading: ShaftReading) => void,
): Tip | null {
  const line = shaft(frame, background);
  if (!line) return null;
  const a = endOfClub(frame, background, line.a, line.b);
  const b = endOfClub(frame, background, line.b, line.a);
  if (inspect) {
    const dx = line.b.x - line.a.x,
      dy = line.b.y - line.a.y;
    inspect({
      slope: dy / dx,
      length: Math.hypot(dx, dy) / frame.height,
      height: (line.a.y + line.b.y) / (2 * frame.height),
      tip: !!a !== !!b,
    });
  }
  if (!a || !b) return a ?? b;
  if (a.ring * 2 + 6 < b.ring) return a;
  if (b.ring * 2 + 6 < a.ring) return b;
  return null;
}

type Measurement = Tip & { ms: number };

// A blurred head is elongated along its travel. Check a narrow strip
// near the predicted position, but output only a measured centroid.
// Require a core, a change against the background and empty flanks.
// A sleeve, a bare shaft or a continuing streak cannot satisfy all three.
function blurredHead(
  frame: ClubFrame,
  bg: Uint8Array,
  predicted: Point,
  last: Measurement,
  previous: Measurement,
): Tip | null {
  const { gray, width: w, height: h } = frame;
  const speed = Math.hypot(last.x - previous.x, last.y - previous.y);
  if (speed < 5 || last.n < 9 || last.n > 158) return null;
  const dx = (last.x - previous.x) / speed,
    dy = (last.y - previous.y) / speed;
  if (Math.abs(dx * last.dx + dy * last.dy) > 0.84) return null;
  const cx = Math.round(predicted.x),
    cy = Math.round(predicted.y);
  if (cx < 28 || cy < 28 || cx >= w - 28 || cy >= h - 28) return null;
  let n = 0,
    sx = 0,
    sy = 0,
    core = 0,
    spill = 0,
    long = 0,
    wide = 0;
  for (let v = -18; v <= 18; v++)
    for (let u = -18; u <= 18; u++) {
      const i = (cy + v) * w + cx + u;
      const contrast = novelty(i, w, gray[i]!, bg);
      if (contrast < 13) continue;
      // Don't count the old head vanishing from the background as motion
      // of the current one. The new stripe must contrast with its flanks.
      const side = Math.round(dx * 8) * w - Math.round(dy * 8);
      if (Math.abs(ridge(gray[i]!, gray[i - side]!, gray[i + side]!)) < 9)
        continue;
      const along = u * dx + v * dy,
        across = v * dx - u * dy;
      if (Math.abs(across) > 7 || Math.abs(along) > 15) {
        if (
          u * last.dx + v * last.dy >= 0 ||
          Math.abs(u * last.dy - v * last.dx) > 3
        )
          spill++;
        continue;
      }
      if (contrast >= 23 && Math.hypot(u, v) < 7) core++;
      n++;
      sx += u;
      sy += v;
      long += along * along;
      wide += across * across;
    }
  if (
    core < 6 ||
    spill > Math.max(9, n * 0.16) ||
    n < Math.max(18, last.n * 0.5) ||
    n > Math.min(220, last.n * 3.6)
  )
    return null;
  const x = sx / n,
    y = sy / n;
  const variance = long / n - (x * dx + y * dy) ** 2;
  const breadth = wide / n - (y * dx - x * dy) ** 2;
  if (
    Math.hypot(x, y) > 6 ||
    breadth < 1.1 ||
    variance < Math.max(13, breadth * 2)
  )
    return null;
  return { x: cx + x, y: cy + y, n, dx: last.dx, dy: last.dy };
}

// A short-lived search window keeps the head in view when the shaft
// washes out against the sky. Only report pixels found in the new frame.
export function clubTracker(background: Uint8Array) {
  let last: Measurement | null = null;
  let previous: Measurement | null = null;
  let confirmed = -Infinity;
  // A short rolling reference absorbs handheld drift without subtracting
  // the moving shaft from itself. Never compare across a scrub.
  const recent: { ms: number; gray: Uint8Array }[] = [];
  return (
    frame: ClubFrame,
    ms: number,
    inspect?: (reading: ShaftReading) => void,
  ): Point | null => {
    const { width, height, gray } = frame;
    if (
      width < 100 ||
      height < 200 ||
      width > 640 ||
      height > 360 ||
      gray.length !== width * height ||
      background.length !== gray.length
    )
      return null;
    const latest = recent.at(-1);
    if (latest && (ms <= latest.ms || ms - latest.ms > 150)) {
      recent.length = 0;
      last = previous = null;
      confirmed = -Infinity;
      background = gray.slice();
    }
    while (recent.length > 1 && (recent[1]?.ms ?? ms) <= ms - 80)
      recent.shift();
    background = recent[0]?.gray ?? background;
    recent.push({ ms, gray: gray.slice() });
    if (recent.length > 6) recent.shift();
    const found = locateClubhead(frame, background, inspect);
    let head = found;
    // A very fast downswing may offer just one sharp shaft near impact.
    // Check the next exposure for the same isolated moving patch. Only
    // bridge one frame, and require comparable area and real displacement.
    if (
      !head &&
      last &&
      last.ms === confirmed &&
      ms > last.ms &&
      ms - last.ms <= 50 &&
      last.y > height * 0.5 &&
      last.n >= 9 &&
      (!previous || last.ms - previous.ms > 95)
    ) {
      const next = compactHead(frame, background, last, last.dx, last.dy, 17);
      if (
        next &&
        next.n > last.n * 0.55 &&
        next.n < last.n * 1.8 &&
        Math.hypot(next.x - last.x, next.y - last.y) > 3
      )
        head = next;
    }
    if (
      last &&
      previous &&
      ms > last.ms &&
      ms - last.ms <= 95 &&
      ms - confirmed < 450 &&
      last.ms > previous.ms &&
      last.ms - previous.ms <= 95
    ) {
      const dt = (ms - last.ms) / (last.ms - previous.ms);
      const tip = {
        x: last.x + (last.x - previous.x) * dt,
        y: last.y + (last.y - previous.y) * dt,
      };
      if (
        !found ||
        (found.n < 7 && Math.hypot(found.x - tip.x, found.y - tip.y) > 13)
      ) {
        const close = compactHead(frame, background, tip, last.dx, last.dy);
        const blur =
          !found && ms - confirmed <= 85 && dt <= 2 && ms - last.ms <= 50
            ? blurredHead(frame, background, tip, last, previous)
            : null;
        if (blur) head = blur;
        else if (
          close &&
          close.n > last.n * 0.45 &&
          close.n < last.n * 2.25 &&
          Math.hypot(close.x - tip.x, close.y - tip.y) < 10
        )
          head = close;
      }
    }
    if (!head) return null;
    if (head === found) confirmed = ms;
    previous = last;
    last = { ...head, ms };
    return { x: head.x / width, y: head.y / height };
  };
}
