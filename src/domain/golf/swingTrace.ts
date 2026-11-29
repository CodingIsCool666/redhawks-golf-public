import { midpoint, type FittedPose } from "./swingFit";
import {
  add,
  sub,
  length,
  mix,
  type Point3,
  type SwingPose,
} from "./swingJoints";
import { projectClub, type Club, type Shaft } from "./swingClub";

type Tip = { x: number; y: number; ms: number; relative: Point3 };
export type ClubDrawing = { club: Club | null; trail: Point3[] };
export type Stroke = { shaft: Shaft | null; tips: Tip[]; drawing: ClubDrawing };

// Round the corners within a continuous run only. Quadratic segments
// stay inside adjacent samples with no overshoot at either end.
export function roundedTrace(points: Point3[]) {
  if (points.length < 3) return points;
  const path = [points[0]!];
  const steps = Math.min(6, Math.floor(60 / (points.length - 2)));
  for (let i = 1; i < points.length - 1; i++) {
    const start = path.at(-1)!;
    const p = points[i]!;
    const end =
      i === points.length - 2 ? points[i + 1]! : mix(p, points[i + 1]!);
    for (let j = 1; j <= steps; j++) {
      const t = j / steps;
      path.push(j === steps ? end : mix(mix(start, p, t), mix(p, end, t), t));
    }
  }
  return path;
}

// Body and shaft share a display clock. Rotate the measured shaft by
// the shorter angle between adjacent detections. Never span a trace gap.
export function interpolateClub(
  from: ClubDrawing | null,
  to: ClubDrawing | null,
  grip: Point3,
  progress: number,
): ClubDrawing | null {
  if (progress >= 1) return to;
  if (!to?.club || !from?.club || from.club.clipped || to.trail.length < 2)
    return null;
  const a = sub(from.club.tip, from.club.grip);
  const b = sub(to.club.tip, to.club.grip);
  const delta = Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y);
  const t = Math.max(0, progress);
  const angle = Math.atan2(a.y, a.x) + t * delta;
  const size = length(a) * (1 - t) + length(b) * t;
  const tip = add(grip, {
    x: size * Math.cos(angle),
    y: size * Math.sin(angle),
    z: 0,
  });
  return {
    club: { grip, tip, clipped: false },
    trail: [...to.trail.slice(0, -1), tip],
  };
}

export function traceClub(
  sample: SwingPose,
  fit: FittedPose,
  aspect: number,
  measurement: Shaft | null,
  ms: number,
  history: Tip[],
): Stroke {
  const club = projectClub(sample, fit, aspect, measurement);
  const shaft = club ? measurement : null;
  const anchor = midpoint(fit.world, "Ankle");
  const tips: Tip[] = [];
  if (shaft && club && !club.clipped) {
    const current = { ...shaft.tip, ms, relative: sub(club.tip, anchor) };
    const last = history.at(-1);
    if (
      last &&
      ms > last.ms &&
      ms - last.ms <= 95 &&
      length(sub(current.relative, last.relative)) <
        Math.min(0.86, 0.075 + 0.042 * (ms - last.ms))
    ) {
      for (const p of history.slice(-21)) if (ms - p.ms < 365) tips.push(p);
    }
    tips.push(current);
  }
  return {
    shaft,
    tips,
    drawing: { club, trail: tips.map((p) => add(anchor, p.relative)) },
  };
}
