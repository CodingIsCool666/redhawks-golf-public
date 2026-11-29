import { swingPoints, type SwingMarks, type SwingPoint } from "./swing";
import { gripCenter, midpoint, fitSwing, type FittedPose } from "./swingFit";
import {
  add,
  scale,
  sub,
  length,
  interpolatePose,
  jointNames,
  mix,
  type SwingPose,
  type Pose,
} from "./swingJoints";
import { orientation, trackFigure, type FigureSample } from "./swingTracking";
import { interpolateClub, traceClub, type Stroke } from "./swingTrace";
import type { Shaft } from "./swingClub";

export type PoseFrame = {
  ms: number;
  pose: SwingPose | null;
  shaft: Shaft | null;
};
export type PosePass = { aspect: number; frames: PoseFrame[] };
export const bodyPaths = ["Hands", "Head", "Hips", "Shoulders"] as const;
export type BodyPath = (typeof bodyPaths)[number];

export function passTimes(
  duration: number,
  marks?: SwingMarks,
  stampsOnly = false,
  playhead = 0,
) {
  if (marks && stampsOnly) return swingPoints.map((key) => marks[key]);
  const times = new Set<number>();
  function span(a: number, b: number, max: number) {
    const n = Math.min(max, Math.max(1, Math.ceil((b - a) / 32)));
    for (let i = 0; i <= n; i++) times.add(Math.round(a + ((b - a) * i) / n));
  }
  // Keep intervals small enough for the same 110 ms continuity limit
  // used by live tracking. A long lead-in should not starve the downswing.
  if (!marks) {
    const from = Math.max(0, Math.min(duration - 6001, playhead - 3000));
    span(from, Math.min(duration - 1, from + 6000), 60);
  } else {
    const down = marks.impact - marks.top;
    const start = Math.max(0, marks.start - 150);
    const finish = Math.min(
      duration - 1,
      marks.impact + Math.max(450, 2 * down),
    );
    const points = [
      start,
      marks.start,
      marks.top,
      marks.delivery,
      marks.impact,
      finish,
    ];
    if (finish - start > 5700) {
      // For very slow motion retain the stamps, with a dense window
      // around the strike. Use live estimates outside the window.
      const from = Math.max(
        start,
        Math.min(marks.impact - 4300, finish - 5600),
      );
      span(from, from + 5600, 56);
      for (const k of swingPoints) times.add(marks[k]);
    } else {
      // Reserve enough samples per interval for continuity. Allocate the
      // remaining budget preferentially to the two phases near contact.
      const lengths = points.slice(1).map((p, i) => p - points[i]!);
      const counts = lengths.map((length) => Math.ceil(length / 110));
      let spare = 60 - counts.reduce((m, n) => m + n, 0);
      for (const i of [3, 2, 1, 4, 0]) {
        const add = Math.max(
          0,
          Math.min(spare, Math.ceil(lengths[i]! / 32) - counts[i]!),
        );
        counts[i]! += add;
        spare -= add;
      }
      for (const [i, count] of counts.entries())
        if (count > 0) span(points[i]!, points[i + 1]!, count);
    }
  }
  return Array.from(times).sort((a, b) => a - b);
}

export function inSampleRange(frames: readonly { ms: number }[], ms: number) {
  const i = frames.findIndex((f) => f.ms >= ms);
  const next = frames[i],
    prior = frames[i - 1];
  return !!next && (next.ms === ms || (!!prior && next.ms - prior.ms <= 110));
}

export function bodyPoint(p: Pose, part: BodyPath) {
  if (part === "Hands") {
    const a = p.leftHand,
      b = p.rightHand;
    if (
      Math.max(a.visibility, b.visibility) < 0.6 ||
      Math.hypot(a.x - b.x, a.y - b.y) > 0.14
    )
      return null;
    return gripCenter(p);
  }
  if (part === "Head") return p.nose.visibility >= 0.65 ? p.nose : null;
  const joint = part === "Shoulders" ? "Shoulder" : "Hip";
  return Math.min(
    p[`left${joint}`].visibility,
    p[`right${joint}`].visibility,
  ) >= 0.5
    ? midpoint(p, joint)
    : null;
}
function setup(first: PoseFrame | undefined, aspect: number) {
  const p = first?.pose?.screen;
  if (
    !p ||
    Math.min(
      p.leftAnkle.visibility,
      p.rightAnkle.visibility,
      p.nose.visibility,
    ) < 0.6
  )
    return null;
  const foot = midpoint(p, "Ankle");
  const height = foot.y - p.nose.y;
  if (height < 0.25 || height > 1 || !Number.isFinite(aspect) || aspect <= 0)
    return null;
  return {
    x: foot.x,
    y: foot.y,
    height,
    aspect,
    width: (Math.abs(p.leftAnkle.x - p.rightAnkle.x) * aspect) / height,
  };
}
export function matchSwings(a: PosePass, b: PosePass) {
  const first = setup(a.frames[0], a.aspect),
    second = setup(b.frames[0], b.aspect);
  if (!first || !second || Math.abs(first.width - second.width) > 0.16)
    return null;
  const scale = first.height / second.height;
  if (scale < 0.55 || scale > 1.85) return null;
  type Difference = { key: SwingPoint; part: BodyPath; distance: number };
  const changes: Difference[] = [];
  let compared = 0;
  for (const [i, key] of swingPoints.entries()) {
    const p = a.frames[i]?.pose?.screen,
      q = b.frames[i]?.pose?.screen;
    if (!p || !q) continue;
    if (i > 0) compared++;
    for (const part of bodyPaths) {
      const start = bodyPoint(p, part),
        end = bodyPoint(q, part);
      if (!start || !end) continue;
      const dx =
        (start.x - first.x) * first.aspect -
        (end.x - second.x) * second.aspect * scale;
      const dy = start.y - first.y - (end.y - second.y) * scale;
      const distance = Math.hypot(dx, dy) / first.height;
      if (distance > 0.04 && distance < 0.7)
        changes.push({ key, part, distance });
    }
  }
  return {
    first,
    second,
    scale,
    compared,
    largest: changes.sort((x, y) => y.distance - x.distance)[0] ?? null,
  };
}

// Use nearby depth readings for the model. Preserve hand position on the
// current frame, even when the grip accelerates rapidly on the downswing.
function filtered(frames: PoseFrame[], i: number, current: SwingPose) {
  const before = frames[i - 1],
    now = frames[i],
    after = frames[i + 1];
  if (!now || !before?.pose || !after?.pose || after.ms - before.ms > 220)
    return current;
  const world = { ...current.world };
  const t = (now.ms - before.ms) / (after.ms - before.ms);
  for (const k of jointNames) {
    const a = before.pose.world[k],
      b = after.pose.world[k],
      p = world[k];
    if (Math.min(a.visibility, b.visibility, p.visibility) < 0.45) continue;
    const change = mix(a, b, t).z - p.z;
    // Reject an isolated depth spike without delaying an accelerating
    // downswing. Both neighbors must agree for the stronger correction.
    const planted =
      k.endsWith("Toe") || k.endsWith("Ankle") || k.endsWith("Heel");
    const agreed = Math.abs(a.z - b.z) < (planted ? 0.07 : 0.045);
    const spike = agreed && Math.abs(change) > 0.085;
    if (Math.abs(change) < 0.24 || spike)
      world[k] = {
        ...p,
        z: p.z + change * (spike ? 0.82 : planted ? 0.62 : 0.45),
      };
  }
  // A one-frame axis reversal that is absent on both sides makes the
  // torso snap. Correct only the model's orientation, around the actual
  // observed center. Retain the raw landmarks for the video overlay.
  const screen = { ...current.screen };
  for (const [a, b] of [
    ["leftHip", "rightHip"],
    ["leftShoulder", "rightShoulder"],
    ["leftToe", "leftHeel"],
    ["rightToe", "rightHeel"],
  ] as const) {
    const axis = (p: Pose) => sub(p[a], p[b]);
    const first = axis(before.pose.world),
      last = axis(after.pose.world);
    const expected = mix(first, last, t),
      span = length(expected);
    if (span < 0.09 || length(sub(first, last)) > span * 0.39) continue;
    const outlier = length(sub(axis(current.world), expected)) / span;
    if (outlier < 0.37) continue;
    const damp = Math.min(0.84, (outlier - 0.25) * 1.8);
    for (const space of ["world", "screen"] as const) {
      const dest = space === "screen" ? screen : world;
      const goal = mix(axis(before.pose[space]), axis(after.pose[space]), t);
      const shift = scale(sub(goal, axis(dest)), damp * 0.5);
      dest[a] = { ...dest[a], ...add(dest[a], shift) };
      dest[b] = { ...dest[b], ...sub(dest[b], shift) };
    }
  }
  return { ...current, world, screen };
}
export function prepareFigure(pass: PosePass) {
  let fit: FittedPose | undefined,
    prior: FigureSample | null = null,
    stroke: Stroke | null = null;
  return pass.frames.map(({ ms, pose, shaft }, i) => {
    const sample = pose ? filtered(pass.frames, i, pose) : null;
    const elapsed = prior ? ms - prior.time : 0;
    fit = sample ? fitSwing(sample, pass.aspect, fit, elapsed) : undefined;
    const next = trackFigure(
      prior,
      fit ?? null,
      ms,
      1,
      prior && elapsed <= 220
        ? { axis: orientation(prior.world), elapsedMs: elapsed }
        : undefined,
    );
    if (!next || next.time !== ms || !fit || !sample) {
      if (elapsed > 110) prior = null;
      fit = undefined;
      stroke = null;
      return { ms, figure: null, drawing: null };
    }
    prior = next;
    stroke = traceClub(sample, fit, pass.aspect, shaft, ms, stroke?.tips ?? []);
    return { ms, figure: next, drawing: stroke.drawing };
  });
}

export function figureAt(frames: ReturnType<typeof prepareFigure>, ms: number) {
  const index = frames.findIndex((f) => f.ms >= ms);
  const right = frames[index],
    left = frames[index - 1];
  if (right && right.ms === ms)
    return right.figure
      ? { pose: right.figure.world, drawing: right.drawing }
      : null;
  // Refuse interpolation across a failed reading, a large gap or a side swap.
  if (!left?.figure || !right?.figure?.smooth || right.ms - left.ms > 110)
    return null;
  const t = (ms - left.ms) / (right.ms - left.ms);
  const pose = interpolatePose(left.figure.world, right.figure.world, t);
  return {
    pose,
    drawing: interpolateClub(
      left.drawing,
      right.drawing,
      midpoint(pose, "Hand"),
      t,
    ),
  };
}
