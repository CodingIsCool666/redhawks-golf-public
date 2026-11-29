import { fitSwing, gripCenter, midpoint, type FittedPose } from "./swingFit";
import {
  add,
  cross,
  dot,
  jointNames,
  length,
  mix,
  sub,
  unit,
  type Joint,
  type Point3,
  type Pose,
  type SwingPose,
} from "./swingJoints";

// The screen overlay can still show a one-handed finish or a partial
// detection. Only reconstruct a two-handed swing when the fit supports it.
// These are broad rejection bounds in model units, not swing targets.
export function usableFigure(fit: FittedPose) {
  if (!fit.gripping) return false;
  const p = fit.world;
  const shoulders = unit(sub(p.leftShoulder, p.rightShoulder));
  const hips = unit(sub(p.leftHip, p.rightHip));
  const chest = midpoint(p, "Shoulder");
  if (dot(shoulders, hips) < -0.42 || chest.y < 0.16 || length(chest) > 0.73)
    return false;
  // An occluded arm can put the grip behind the golfer's back at
  // impact. The hands can legitimately wrap behind a high finish.
  const reach = sub(midpoint(p, "Wrist"), chest);
  if (reach.y < -0.14 && dot(reach, unit(cross(shoulders, chest))) < -0.08)
    return false;
  // A whole-body side swap can leave the shoulders and hips in agreement
  // while both shoes AND the knees point back through the pelvis. One
  // pivoting foot alone is not evidence of a reversed stance.
  const forward = cross(hips, { x: 0, y: 1, z: 0 });
  const shins = sub(mix(p.leftKnee, p.rightKnee), midpoint(p, "Ankle"));
  if (
    dot(forward, shins) < -0.01 &&
    dot(forward, unit(sub(p.leftToe, p.leftHeel))) < -0.28 &&
    dot(forward, unit(sub(p.rightToe, p.rightHeel))) < -0.28
  )
    return false;
  for (const s of ["left", "right"] as const) {
    const shoulder = p[`${s}Shoulder`],
      elbow = p[`${s}Elbow`],
      wrist = p[`${s}Wrist`];
    const hip = p[`${s}Hip`],
      knee = p[`${s}Knee`],
      ankle = p[`${s}Ankle`];
    const upper = length(sub(shoulder, elbow)),
      lower = length(sub(wrist, elbow));
    const thigh = length(sub(hip, knee)),
      shin = length(sub(ankle, knee));
    if (
      upper < 0.14 ||
      upper > 0.43 ||
      lower < 0.12 ||
      lower > 0.41 ||
      length(sub(shoulder, wrist)) > 0.71 ||
      thigh < 0.21 ||
      thigh > 0.61 ||
      shin < 0.2 ||
      shin > 0.61 ||
      knee.y > hip.y ||
      ankle.y > hip.y - 0.36
    )
      return false;
  }
  return true;
}

export type FigureSample = { world: Pose; time: number; smooth: boolean };

// Keep just a direction for adjacent steps in the same clip. A golfer
// can turn the shoulders rapidly, but a simultaneous reversal of head,
// shoulders and pelvis usually means the detector has swapped sides.
export function orientation(p: Pose) {
  const side = (part: "Hip" | "Shoulder" | "Ear") =>
    unit(sub(p[`left${part}`], p[`right${part}`]));
  return unit(add(add(side("Ear"), side("Shoulder")), side("Hip")));
}

export type FacingHint = { axis: Point3; elapsedMs: number };

export function abruptTurn(p: Pose, hint?: FacingHint) {
  if (!hint || hint.elapsedMs > 220) return false;
  // Allow perspective noise plus a fast turn across the recorded
  // interval. A short frame step carries more evidence than a long jump.
  const maxTurn = 0.48 + hint.elapsedMs * 0.0095;
  return dot(hint.axis, orientation(p)) < Math.cos(maxTurn);
}

export function trackFigure(
  previous: FigureSample | null,
  fit: FittedPose | null,
  time: number,
  rate: number,
  hint?: FacingHint,
) {
  // Do not renew this deadline on a second miss or reuse an estimate
  // from a different position after a pause or a scrub.
  const elapsed = previous ? time - previous.time : 0;
  const recent =
    previous && rate > 0 && elapsed > 0 && elapsed <= Math.min(110, 180 * rate)
      ? previous
      : null;
  if (!fit || !usableFigure(fit) || abruptTurn(fit.world, hint)) return recent;
  if (recent) {
    // Don't interpolate through a left/right swap. Both shoulders would
    // collapse into the chest partway through such a transition.
    for (const part of ["Hip", "Shoulder", "Ear"] as const) {
      const axis = (p: Pose) => unit(sub(p[`left${part}`], p[`right${part}`]));
      if (dot(axis(recent.world), axis(fit.world)) < -0.12) return recent;
    }
  }
  return { world: fit.world, time, smooth: !!recent };
}

// Reflect both camera spaces and restore anatomical left and right.
export function unmirror(sample: SwingPose): SwingPose {
  const screen = {} as Pose,
    world = {} as Pose;
  for (const key of jointNames) {
    const other = (
      key.startsWith("left")
        ? "right" + key.slice(4)
        : key.replace(/^right/, "left")
    ) as Joint;
    const a = sample.screen[other],
      b = sample.world[other];
    screen[key] = { ...a, x: 1 - a.x };
    world[key] = { ...b, x: -b.x };
  }
  return { screen, world, uncertain: sample.uncertain };
}

// An independent estimate can lose the far arm at the top. A mirrored
// read of the very same pixels sometimes resolves that occlusion. Keep
// the first reading unless the retry agrees on the golfer and the grip
// is close to a hand already in the original detection.
export function recoverStill(
  first: SwingPose,
  aspect: number,
  retry: () => SwingPose | null,
  direction?: FacingHint,
) {
  const fit = fitSwing(first, aspect);
  if (usableFigure(fit) && !abruptTurn(fit.world, direction)) return first;
  const p = first.screen;
  const distance = (a: Point3, b: Point3) =>
    Math.hypot((a.x - b.x) * aspect, a.y - b.y) * fit.scale;
  if (
    Math.min(
      p.leftHand.visibility,
      p.rightHand.visibility,
      p.leftWrist.visibility,
      p.rightWrist.visibility,
    ) > 0.65 &&
    distance(p.leftWrist, p.rightWrist) > 0.32 &&
    distance(p.leftHand, p.rightHand) > 0.32
  )
    return first;
  const mirrored = retry();
  if (!mirrored) return first;
  const second = unmirror(mirrored);
  const q = second.screen;
  for (const part of ["Hip", "Shoulder"] as const)
    if (distance(midpoint(p, part), midpoint(q, part)) > 0.12) return first;
  if (
    ![p.leftHand, p.rightHand].some(
      (hand) => hand.visibility >= 0.3 && distance(hand, gripCenter(q)) < 0.18,
    )
  )
    return first;
  const alternate = fitSwing(second, aspect);
  return usableFigure(alternate) && !abruptTurn(alternate.world, direction)
    ? second
    : first;
}
