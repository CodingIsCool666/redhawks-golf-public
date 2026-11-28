// Coordinates are fractions of the video, timestamps in media milliseconds.
// Keep at most one measurement per 1/60 second, even on a looping replay.
export type TrailPoint = { x: number; y: number; ms: number };

export function recordPoint(points: TrailPoint[], point: TrailPoint) {
  const slot = (p: TrailPoint) => Math.round(p.ms * 0.06);
  const previous = points.at(-1);
  if (!previous || slot(previous) < slot(point)) return [...points, point];
  const i = points.findIndex((p) => slot(p) >= slot(point));
  const next = points.slice();
  next.splice(i, next[i] && slot(next[i]) === slot(point) ? 1 : 0, point);
  return next;
}

function distance(a: TrailPoint, b: TrailPoint, aspect: number) {
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y);
}

// Only consider a longer step through impact if a nearby exposure
// continues the same sweep. Keep the normal playback path allocation-free.
function supportedSweep(
  points: TrailPoint[],
  i: number,
  run: TrailPoint[],
  aspect: number,
) {
  const p = points[i]!,
    prev = run.at(-1)!;
  const continues = (a: TrailPoint, b: TrailPoint, c: TrailPoint) => {
    const dot =
      (b.x - a.x) * (c.x - b.x) * aspect ** 2 + (b.y - a.y) * (c.y - b.y);
    return dot > 0.6 * distance(a, b, aspect) * distance(b, c, aspect);
  };
  for (let offset = 2; offset <= 5; offset++) {
    const prior = run.at(-offset);
    if (!prior || prev.ms - prior.ms > 70) break;
    if (distance(prior, prev, aspect) > 0.01) {
      if (prior.y >= 0.48 && continues(prior, prev, p)) return true;
      break;
    }
  }
  for (let offset = 1; offset <= 4; offset++) {
    const next = points[i + offset];
    if (!next || next.ms - p.ms > 70) break;
    if (distance(next, p, aspect) > 0.01)
      return next.y >= 0.48 && continues(prev, p, next);
  }
  return false;
}

// Establish a moving run before displaying anything. Don't draw a straight
// chord across a missing stretch, a seek or a jump to a different object.
export function trailRuns(points: TrailPoint[], aspect: number) {
  const runs: TrailPoint[][] = [];
  let run: TrailPoint[] = [];
  let steps = 0;
  let spread = 0;
  function flush() {
    const [first, second] = run;
    // After an established arc two consecutive exposures can be all
    // that is visible through contact. Never join them to the backswing.
    const contact =
      runs.length > 0 &&
      run.length === 2 &&
      first &&
      second &&
      second.ms - first.ms <= 50 &&
      first.y > 0.5 &&
      second.y > 0.5 &&
      spread < 0.14;
    if ((steps >= 2 || contact) && spread > 0.027) runs.push(run);
    run = [];
    steps = 0;
    spread = 0;
  }
  // High-frame-rate edits often duplicate each exposure. A repeated
  // frame shouldn't cut the time budget for a fast step in half.
  let movedAt = 0;
  for (const [i, p] of points.entries()) {
    const prev = run.at(-1);
    const after = points[i + 1];
    if (prev) {
      const gap = p.ms - prev.ms;
      const step = distance(prev, p, aspect);
      if (after && after.ms - prev.ms <= 135 && step > 0.035) {
        // One weak frame can see only half of the shaft. Reject an
        // abrupt excursion and return, including diagonal spikes.
        const back = distance(p, after, aspect);
        const direct = distance(prev, after, aspect);
        if (
          direct < step * 0.55 ||
          (back > 0.035 && direct < 0.69 * (step + back))
        )
          continue;
      }
      const largeStep = step > Math.min(0.21, 0.025 + 0.004 * gap);
      if (
        gap > 135 ||
        (largeStep &&
          (gap > 60 ||
            Math.min(p.y, prev.y) <= 0.5 ||
            step > Math.min(0.245, 0.025 + (p.ms - movedAt) * 0.0054) ||
            !supportedSweep(points, i, run, aspect)))
      )
        flush();
      else if (step > 0.004) {
        steps++;
        movedAt = p.ms;
      }
    }
    if (!run.length) movedAt = p.ms;
    const first = run[0];
    if (first) spread = Math.max(spread, distance(first, p, aspect));
    run.push(p);
  }
  flush();
  return runs;
}

// Use short rounded joins through the observed points. A paused frame never
// shows a measurement from later in the recording.
export function visibleTrail(runs: TrailPoint[][], ms: number) {
  const xy = (x: number, y: number) =>
    Math.round(x * 1000) + " " + Math.round(y * 1000);
  let path = "";
  let tip: TrailPoint | null = null;
  for (const run of runs) {
    let prev: TrailPoint | undefined;
    let before: TrailPoint | undefined;
    for (const p of run) {
      if (p.ms > ms) break;
      if (!prev) path += "M" + xy(p.x, p.y);
      else {
        // Smooth a few pixels of tip jitter in the interior of a run.
        const x = before ? (before.x + prev.x * 3 + p.x) / 5 : prev.x;
        const y = before ? (before.y + prev.y * 3 + p.y) / 5 : prev.y;
        path += "Q" + xy(x, y) + " " + xy((x + p.x) / 2, (y + p.y) / 2);
        tip = p;
      }
      before = prev;
      prev = p;
    }
    if (prev && prev === tip) path += "L" + xy(prev.x, prev.y);
  }
  return { path, tip: tip && ms - tip.ms < 55 ? tip : null };
}
