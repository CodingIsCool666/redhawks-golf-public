import {
  add,
  cross,
  dot,
  jointNames,
  length,
  mix,
  scale,
  sub,
  unit,
  type Landmark,
  type Point3,
  type Pose,
  type SwingPose,
} from "./swingJoints";

const sides = ["left", "right"] as const;
const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n));
const visible = (p: Landmark) => p.visibility >= 0.36;
const anchored = (p: Landmark, at: Point3): Landmark => ({
  ...at,
  visibility: p.visibility,
});

export function midpoint(
  p: Pose,
  part: "Hip" | "Shoulder" | "Wrist" | "Hand" | "Ear" | "Ankle",
) {
  return mix(p[`left${part}`], p[`right${part}`]);
}

function handWeight(a: Landmark, b: Landmark) {
  const left = a.visibility ** 2,
    right = b.visibility ** 2;
  return left + right ? right / (left + right) : 0.5;
}

export function gripCenter(screen: Pose) {
  const a = screen.leftHand,
    b = screen.rightHand;
  return mix(a, b, handWeight(a, b));
}

// Map the recording to a single hip-centred camera plane. The model's
// metric predictions are much less reliable for the two overlapping
// hands than its image coordinates. Use the long body segments for scale.
export function imageScale({ screen, world }: SwingPose, aspect: number) {
  const center = midpoint(screen, "Hip"),
    origin = midpoint(world, "Hip");
  let weight = 0,
    sum = 0;
  for (const key of [
    "leftShoulder",
    "rightShoulder",
    "leftEar",
    "rightEar",
    "leftAnkle",
    "rightAnkle",
    "leftKnee",
    "rightKnee",
  ] as const) {
    const p = screen[key],
      q = world[key];
    const x = (p.x - center.x) * aspect,
      y = center.y - p.y;
    const span = Math.hypot(x, y);
    if (span < 0.035 || !visible(p)) continue;
    const w = span * p.visibility;
    sum += (w * Math.hypot(q.x - origin.x, q.y - origin.y)) / span;
    weight += w;
  }
  return clamp(weight ? sum / weight : 2, 1.15, 12);
}

function axis(p: Pose, part: "Hip" | "Shoulder" | "Ear") {
  return sub(p[`left${part}`], p[`right${part}`]);
}

// Solve the middle joint in the bend plane seen in this frame. Keep
// the endpoints fixed so rotating an upper arm cannot displace the grip.
// Allow mild changes in reach for perspective and different proportions.
function hinge(
  a: Point3,
  b: Point3,
  c: Point3,
  upper: number,
  lower: number,
  prior?: Point3,
) {
  const reach = sub(c, a),
    d = length(reach);
  if (d < 0.035) return b;
  const normal = scale(reach, 1 / d);
  const along = clamp(
    (d * d + upper * upper - lower * lower) / (2 * d),
    0.25 * d,
    0.75 * d,
  );
  const pivot = add(a, scale(normal, along));
  const radial = (p: Point3) =>
    sub(sub(p, pivot), scale(normal, dot(sub(p, pivot), normal)));
  const bend = radial(b);
  const old = prior && radial(prior);
  const plane = old
    ? mix(bend, old, clamp(0.035 / (length(bend) + 0.02), 0.12, 0.54))
    : bend;
  const radius = Math.sqrt(Math.max(0, upper * upper - along * along));
  const size = clamp(length(bend), Math.max(0, radius - 0.068), radius + 0.05);
  return add(pivot, scale(unit(plane), size));
}

export type FittedPose = {
  world: Pose;
  scale: number;
  gripping: boolean;
  gripAgeMs: number | null;
};

// Lowest point of the shoe relative to its ankle, measured on the rest
// mesh. The pivot moves from the heel to the toe when the golfer turns.
export function soleOffset(direction: Point3) {
  const rise = direction.y;
  const vertical = Math.sqrt(Math.max(0, 1 - rise * rise));
  return Math.min(
    -0.076 * vertical - 0.021 * rise,
    -0.07 * vertical + 0.175 * rise,
  );
}

// Intersect the allowable depths from two anchors. With perspective,
// the projected reach can already exceed a segment. In that case use
// the nearest compromise and let the figure check reject a bad fit.
function limitDepth(
  point: Point3,
  a: Point3,
  aReach: number,
  b: Point3,
  bReach: number,
) {
  const span = (q: Point3, reach: number) =>
    Math.sqrt(
      Math.max(
        0.0025,
        reach ** 2 - (point.x - q.x) ** 2 - (point.y - q.y) ** 2,
      ),
    );
  const first = span(a, aReach),
    second = span(b, bReach);
  const far = Math.max(a.z - first, b.z - second);
  const near = Math.min(a.z + first, b.z + second);
  point.z = far <= near ? clamp(point.z, far, near) : (far + near) / 2;
}

// Stabilize direction only. The midpoint still follows the current image.
// Close or overlapping endpoints have especially noisy inferred roll.
function steadyAxis(
  current: Point3,
  previous: Point3,
  dt: number,
  response: number,
) {
  if (length(previous) < 0.001 || length(current) < 0.001) return current;
  const a = unit(previous),
    b = unit(current);
  const weight = 1 - Math.exp(-dt / response);
  return scale(unit(mix(a, b, weight)), length(current));
}

// Remove pitch common to the shoes without flattening a toe pivot.
function groundFeet(p: Pose, old: Pose | undefined, dt: number) {
  const feet = sides.map((s) => {
    const toe = p[`${s}Toe`],
      heel = p[`${s}Heel`];
    let v = sub(toe, heel);
    if (old) {
      const prior = old[`${s}Ankle`],
        ankle = p[`${s}Ankle`];
      const displaced = Math.hypot(ankle.x - prior.x, ankle.y - prior.y);
      // Keep the observed pitch for the heel pivot. A planted foot's
      // sideways slide in model depth tends to be tracker noise.
      const still = displaced < 0.055;
      const axis = sub(old[`${s}Toe`], old[`${s}Heel`]);
      const horiz = steadyAxis(
        { ...v, y: 0 },
        { ...axis, y: 0 },
        dt,
        still ? 90 : 24,
      );
      v = { ...horiz, y: v.y };
      const dz = (prior.z - ankle.z) * Math.exp(-dt / (still ? 100 : 24));
      for (const point of [toe, heel, ankle]) point.z += dz;
    }
    return {
      toe,
      heel,
      ankle: p[`${s}Ankle`],
      v,
      pitch: Math.atan2(v.y, Math.hypot(v.x, v.z)),
    };
  });
  const level = clamp(Math.max(...feet.map((f) => f.pitch)), -0.65, 0.14);
  const soles = feet.map(({ toe, heel, ankle, v, pitch }) => {
    const tilt = clamp(pitch - level + 0.06, -1.28, 0);
    const horizontal = Math.hypot(v.x, v.z);
    let direction =
      horizontal > 0.001
        ? {
            x: (v.x / horizontal) * Math.cos(tilt),
            y: Math.sin(tilt),
            z: (v.z / horizontal) * Math.cos(tilt),
          }
        : { x: 0, y: 0, z: 1 };
    if (old) {
      const side = toe === p.leftToe ? "left" : "right";
      const before = unit(sub(old[`${side}Toe`], old[`${side}Heel`]));
      const rotation = Math.acos(clamp(dot(direction, before), -1, 1));
      const limit = 0.08 + 0.005 * dt;
      if (rotation > limit && dot(direction, before) > 0)
        direction = unit(mix(before, direction, limit / rotation));
    }
    Object.assign(toe, add(heel, scale(direction, Math.max(0.1, length(v)))));
    return ankle.y + soleOffset(direction);
  });
  const floor = (soles[0]! + soles[1]!) * 0.5;
  feet.forEach(({ toe, heel, ankle }, i) => {
    const shift = clamp(floor - soles[i]!, -0.115, 0.115);
    for (const point of [ankle, heel, toe]) point.y += shift;
  });
}

// The tracker remains the source of every position. Fit the drawing to
// the visible body and use inferred depth as a prior, never a swing preset.
export function fitSwing(
  sample: SwingPose,
  aspect: number,
  previous?: FittedPose,
  dt = 0,
): FittedPose {
  const { screen, world } = sample;
  const old = dt > 0 && dt <= 110 ? previous : undefined;
  const measured = imageScale(sample, aspect);
  const size = old
    ? old.scale + (measured - old.scale) * (1 - Math.exp(-dt / 450))
    : measured;
  const origin = midpoint(screen, "Hip");
  const p = {} as Pose;
  for (const key of jointNames) {
    const src = screen[key],
      depth = world[key];
    const image = {
      x: (src.x - origin.x) * aspect * size,
      y: (origin.y - src.y) * size,
      z: depth.z,
    };
    const trust = clamp((src.visibility - 0.14) / 0.34, 0.14, 1);
    p[key] = anchored(src, mix(depth, image, trust));
  }

  // The width of a shoulder line shrinks on screen as the chest turns.
  // Preserve its tilt, and use the observed side order to resolve depth.
  for (const part of ["Hip", "Shoulder", "Ear"] as const) {
    const a = `left${part}` as const,
      b = `right${part}` as const;
    const span = axis(p, part),
      raw = axis(world, part);
    const center = midpoint(p, part);
    const width = part === "Hip" ? 0.226 : part === "Shoulder" ? 0.37 : 0.15;
    const target = clamp(length(raw), width * 0.94, width * 1.08);
    const projected = Math.hypot(span.x, span.y);
    const depth = Math.sqrt(
      Math.max(0, target * target - projected * projected),
    );
    const hint = raw.z || screen[b].z - screen[a].z;
    const z =
      span.z +
      0.56 *
        (Math.sign(hint) * depth - span.z) *
        clamp(Math.abs(hint) / (width * 0.42), 0, 1);
    let dir = { ...span, z };
    const prev = old && axis(old.world, part);
    if (prev && dot(dir, prev) < 0 && projected < width * 0.48)
      dir = { ...dir, z: prev.z };
    if (length(dir) < 0.01) dir = prev ?? raw;
    if (prev && dot(dir, prev) > 0) {
      // Dampen depth chatter when the visible shoulder/hip line is
      // unchanged, with a fast response as the golfer turns through.
      const change = Math.hypot(dir.x - prev.x, dir.y - prev.y) / width;
      const response = (part === "Hip" ? 58 : 40) / (1 + change * 8);
      dir = steadyAxis(dir, prev, dt, response);
    }
    const half = scale(unit(dir), 0.5 * target);
    p[a] = anchored(p[a], add(center, half));
    p[b] = anchored(p[b], sub(center, half));
  }

  const chest = midpoint(p, "Shoulder");
  const forward = unit(cross(axis(p, "Shoulder"), chest));
  // When hands cross the body, depth estimates sometimes put the forearm
  // inside the rib cage. Keep the camera coordinates and displace only in
  // depth, tapering the constraint as the torso turns edge-on.
  function clearTorso(point: Point3) {
    const h = clamp(point.y / Math.max(0.1, chest.y), 0, 1);
    const dx = (point.x - chest.x * h) / 0.24;
    const dy = (point.y - chest.y * h) / 0.17;
    const margin = 0.215 * Math.sqrt(Math.max(0, 1 - dx * dx - dy * dy));
    if (!margin) return;
    const sign = Math.sign(forward.z);
    const inside = margin - (point.z - chest.z * h) * sign;
    const facing = clamp((Math.abs(forward.z) - 0.18) / 0.46, 0, 1);
    if (inside > 0) point.z += sign * facing * Math.min(0.27, inside);
  }
  const a = screen.leftHand,
    b = screen.rightHand;
  const gap = Math.hypot((a.x - b.x) * aspect, a.y - b.y) * size;
  // When the far hand crosses behind the near hand it can briefly jump
  // away. A wider exit threshold needs both a prior grip and a visible
  // anchor. Two visible hands can still separate immediately.
  const wristGap =
    Math.hypot(
      (screen.leftWrist.x - screen.rightWrist.x) * aspect,
      screen.leftWrist.y - screen.rightWrist.y,
    ) * size;
  const observed =
    gap < 0.215 && wristGap < 0.255 && (visible(a) || visible(b));
  const age = old?.gripAgeMs != null ? old.gripAgeMs + dt : null;
  const gripAgeMs = observed
    ? 0
    : age !== null && age <= 160 && (!visible(a) || !visible(b))
      ? age
      : null;
  const gripping =
    observed ||
    (gripAgeMs !== null &&
      gap < 0.32 &&
      wristGap < 0.32 &&
      Math.max(a.visibility, b.visibility) > 0.55);
  if (gripping) {
    // A shared contact on the handle, including when one wrist is behind
    // the other. Two clearly separated hands are allowed to stay apart.
    const center = (part: "Wrist" | "Hand") => {
      const l = screen[`left${part}`],
        r = screen[`right${part}`];
      const weight = handWeight(l, r);
      const joint = mix(l, r, weight);
      const z = mix(world[`left${part}`], world[`right${part}`], weight).z;
      return {
        x: (joint.x - origin.x) * size * aspect,
        y: (origin.y - joint.y) * size,
        z,
      };
    };
    const wrist = center("Wrist"),
      hand = center("Hand");
    // Limit depth by the reach from BOTH shoulders. This is especially
    // important when the far forearm disappears behind the near one.
    limitDepth(wrist, p.leftShoulder, 0.625, p.rightShoulder, 0.625);
    const offset = sub(wrist, chest);
    const through = dot(offset, forward);
    if (through < 0.12 && length(offset) < 0.58)
      wrist.z += forward.z * (0.12 - through);
    clearTorso(wrist);
    limitDepth(wrist, p.leftShoulder, 0.65, p.rightShoulder, 0.65);
    const delta = sub(hand, wrist);
    delta.z = clamp(delta.z, -0.065, 0.065);
    const prior = old?.gripping ? old.world : undefined;
    const handle = prior
      ? steadyAxis(
          delta,
          sub(midpoint(prior, "Hand"), midpoint(prior, "Wrist")),
          dt,
          20,
        )
      : delta;
    const grip = add(wrist, scale(unit(handle), 0.08));
    let spread = sub(p.leftWrist, p.rightWrist);
    spread.z = clamp(spread.z, -0.065, 0.065);
    if (prior) {
      const before = sub(prior.leftWrist, prior.rightWrist);
      const unreliable =
        wristGap < 0.05 || Math.min(a.visibility, b.visibility) < 0.48;
      if (length(spread) < 0.008 || (unreliable && dot(spread, before) < 0))
        spread = before;
      else spread = steadyAxis(spread, before, dt, unreliable ? 90 : 36);
    }
    const half = scale(unit(spread), 0.043);
    for (const s of sides) {
      const sign = s === "left" ? 1 : -1;
      const wk = `${s}Wrist` as const,
        hk = `${s}Hand` as const;
      p[wk] = anchored(p[wk], add(wrist, scale(half, sign)));
      p[hk] = anchored(p[hk], add(grip, scale(half, sign * 0.5)));
    }
  }
  groundFeet(p, old?.world, dt);
  for (const s of sides) {
    const e = `${s}Elbow` as const,
      k = `${s}Knee` as const,
      foot = `${s}Ankle` as const;
    const elbow = hinge(
      p[`${s}Shoulder`],
      p[e],
      p[`${s}Wrist`],
      0.306,
      0.272,
      old?.world[e],
    );
    const knee = hinge(p[`${s}Hip`], p[k], p[foot], 0.425, 0.41, old?.world[k]);
    // The bend plane mostly helps with depth. Keep a clearly visible
    // elbow close to the recorded pixels, especially on a straight arm.
    const elbowTrust = clamp((p[e].visibility - 0.36) / 0.45, 0, 1);
    const fitted = mix(p[e], elbow, 1 - elbowTrust * 0.76);
    fitted.z = elbow.z;
    p[e] = anchored(p[e], fitted);
    if (gripping) {
      clearTorso(p[e]);
      limitDepth(p[e], p[`${s}Shoulder`], 0.355, p[`${s}Wrist`], 0.32);
    }
    p[k] = anchored(p[k], mix(p[k], knee, 0.63));
  }
  if (old) {
    // A single view cannot disambiguate a sudden depth reversal. Filter
    // the common body translation, independently of the shoulder turn.
    const delta = midpoint(old.world, "Shoulder").z - chest.z;
    const correction = delta * Math.exp(-dt / 95);
    for (const key of [
      "leftShoulder",
      "rightShoulder",
      "nose",
      "leftEar",
      "rightEar",
    ] as const)
      p[key].z += correction;
    for (const key of [
      "leftElbow",
      "rightElbow",
      "leftHand",
      "rightHand",
      "leftWrist",
      "rightWrist",
    ] as const)
      p[key].z += correction * 0.77;
  }
  return { world: p, scale: size, gripping, gripAgeMs };
}
