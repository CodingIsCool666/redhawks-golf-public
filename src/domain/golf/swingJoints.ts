export type Point3 = { x: number; y: number; z: number };
export type Landmark = Point3 & { visibility: number };
const poseIds = {
  nose: 0,
  leftEar: 7,
  rightEar: 8,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftHand: 19,
  rightHand: 20,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
  leftHeel: 29,
  rightHeel: 30,
  leftToe: 31,
  rightToe: 32,
};
export type Joint = keyof typeof poseIds;
export const jointNames = Object.keys(poseIds) as Joint[];
export type Pose = Record<Joint, Landmark>;
export type SwingPose = { screen: Pose; world: Pose; uncertain: boolean };
export const connections: [Joint, Joint][] = [
  ["leftShoulder", "leftElbow"],
  ["leftElbow", "leftWrist"],
  ["leftWrist", "leftHand"],
  ["rightShoulder", "rightElbow"],
  ["rightElbow", "rightWrist"],
  ["rightWrist", "rightHand"],
  ["leftShoulder", "leftHip"],
  ["rightShoulder", "rightHip"],
  ["leftHip", "leftKnee"],
  ["leftKnee", "leftAnkle"],
  ["leftAnkle", "leftToe"],
  ["rightHip", "rightKnee"],
  ["rightKnee", "rightAnkle"],
  ["rightAnkle", "rightToe"],
  ["leftShoulder", "rightShoulder"],
  ["leftHip", "rightHip"],
];

export function add(a: Point3, b: Point3) {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}
export function sub(a: Point3, b: Point3) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
export function scale(a: Point3, k: number) {
  return { x: a.x * k, y: a.y * k, z: a.z * k };
}
export function mix(a: Point3, b: Point3, t = 0.5) {
  return add(a, scale(sub(b, a), t));
}
export function length(v: Point3) {
  return Math.hypot(v.x, v.y, v.z);
}
export function unit(a: Point3) {
  return scale(a, 1 / (length(a) || 1));
}
export function cross(a: Point3, b: Point3) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}
export function dot(a: Point3, b: Point3) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function valid(p: Landmark | undefined): p is Landmark {
  return (
    !!p &&
    [p.x, p.y, p.z, p.visibility].every(Number.isFinite) &&
    p.visibility >= 0 &&
    p.visibility <= 1
  );
}

// Keep image points separate from model coordinates relative to the pelvis.
// The figure uses a right-handed frame with up and towards the viewer positive.
export function readPose(
  image?: readonly Landmark[],
  model?: readonly Landmark[],
): SwingPose | null {
  if (!image || !model) return null;
  const screen = {} as Pose,
    world = {} as Pose;
  for (const name of jointNames) {
    const id = poseIds[name],
      p = image[id],
      q = model[id];
    if (
      !valid(p) ||
      !valid(q) ||
      Math.max(Math.abs(q.x), Math.abs(q.y), Math.abs(q.z)) > 3
    )
      return null;
    screen[name] = { x: p.x, y: p.y, z: p.z, visibility: p.visibility };
    world[name] = { x: q.x, y: -q.y, z: -q.z, visibility: p.visibility };
  }
  const {
    leftHip,
    rightHip,
    leftShoulder,
    rightShoulder,
    leftAnkle,
    rightAnkle,
  } = world;
  const torso = length(
    sub(mix(leftHip, rightHip), mix(leftShoulder, rightShoulder)),
  );
  if (
    torso < 0.22 ||
    torso > 1 ||
    Math.min(
      leftHip.visibility,
      rightHip.visibility,
      leftShoulder.visibility,
      rightShoulder.visibility,
    ) < 0.35
  )
    return null;
  const visible = (p: Landmark) =>
    p.visibility > 0.4 && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
  if (
    !visible(screen.nose) ||
    ![screen.leftAnkle, screen.rightAnkle].some(visible) ||
    Math.max(leftAnkle.y, rightAnkle.y) > -0.12
  )
    return null;
  const uncertain = [
    screen.leftHand,
    screen.rightHand,
    screen.leftWrist,
    screen.rightWrist,
    screen.leftElbow,
    screen.rightElbow,
    screen.leftKnee,
    screen.rightKnee,
    screen.leftAnkle,
    screen.rightAnkle,
  ].some((p) => !visible(p));
  return { screen, world, uncertain };
}

// A jump in the inferred depth often comes from a hidden arm or from two
// overlapping legs. Use the visible motion to decide how quickly to follow
// the estimate. All intervals are in video milliseconds, even at 1/4 speed.
const adjacentMs = 110;

export function interpolatePose(a: Pose, b: Pose, t: number): Pose {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const pose = {} as Pose;
  for (const key of jointNames)
    pose[key] = { ...mix(a[key], b[key], t), visibility: b[key].visibility };
  return pose;
}

function follow(
  previous: SwingPose,
  current: SwingPose,
  key: Joint,
  dt: number,
) {
  const a = previous.world[key],
    b = current.world[key];
  const image = sub(previous.screen[key], current.screen[key]);
  const onScreen = Math.hypot(image.x, image.y);
  const d = sub(b, a);
  const distance = length(d);
  const extremity = key.endsWith("Hand") || key.endsWith("Wrist");
  const planted =
    key.endsWith("Toe") || key.endsWith("Heel") || key.endsWith("Ankle");
  // Allow the hands to accelerate through impact. A depth change without
  // corresponding motion in the image gets a longer settling time.
  const projected = Math.max(onScreen * 2.5, Math.hypot(d.x, d.y) * 0.6);
  const signal = Math.min(
    distance,
    Math.max(projected, Math.min(0.045, Math.abs(d.z) * 0.24)),
  );
  const active = Math.min(
    1,
    Math.max(0, (signal - 0.008) / (planted ? 0.12 : 0.065)),
  );
  const response =
    (planted ? 125 : 86) * (1 - active) + (extremity ? 9 : 15) * active;
  const trust = Math.min(1, Math.max(0, (b.visibility - 0.24) / 0.48));
  const maxTravel =
    (extremity
      ? 0.014
      : key.endsWith("Elbow")
        ? 0.008
        : planted
          ? 0.002
          : 0.004) *
      dt +
    0.01;
  const depthOnly = Math.abs(d.z) > 0.08 && projected < 0.016;
  const fraction =
    Math.min(
      1 - Math.exp(-dt / response),
      (depthOnly ? 0.018 + dt * 0.0005 : maxTravel) / (distance || 1),
    ) * trust;
  return { ...mix(a, b, fraction), visibility: b.visibility };
}

// Limb lengths change slowly, even through a fast turn. A foreshortened
// segment or an occluded endpoint must not stretch an arm across the scene.
const chains: [Joint, Joint][] = [];
for (const s of ["left", "right"] as const) {
  chains.push(
    [`${s}Shoulder`, `${s}Elbow`],
    [`${s}Elbow`, `${s}Wrist`],
    [`${s}Wrist`, `${s}Hand`],
    [`${s}Hip`, `${s}Knee`],
    [`${s}Knee`, `${s}Ankle`],
    [`${s}Ankle`, `${s}Heel`],
    [`${s}Heel`, `${s}Toe`],
  );
}

export function blendPose(
  previous: SwingPose,
  current: SwingPose,
  dt: number,
  lastSeen: Pose = previous.world,
): SwingPose {
  if (dt <= 0 || dt > adjacentMs) return current;
  const world = {} as Pose;
  const screen = {} as Pose;
  for (const key of jointNames) {
    world[key] = follow(previous, current, key, dt);
    const p = previous.screen[key],
      q = current.screen[key];
    const speed = Math.hypot(q.x - p.x, q.y - p.y);
    screen[key] = {
      ...mix(p, q, Math.min(1, 0.49 + speed * 6 + dt / 420)),
      visibility: q.visibility,
    };
  }
  let uncertain = current.uncertain;
  // Keep a one-frame side swap from turning the head or torso inside out.
  for (const [left, right] of [
    ["leftEar", "rightEar"],
    ["leftShoulder", "rightShoulder"],
    ["leftHip", "rightHip"],
  ] as const) {
    const old = sub(previous.world[left], previous.world[right]);
    const actual = sub(current.world[left], current.world[right]);
    const midpoint = mix(world[left], world[right]);
    const flipped =
      dot(old, actual) < 0 &&
      dot(sub(lastSeen[left], lastSeen[right]), actual) < 0;
    const span = length(old);
    if (span < 0.02) continue;
    const half = flipped
      ? scale(old, 0.5)
      : scale(
          unit(sub(world[left], world[right])),
          0.5 * (span + (length(actual) - span) * (1 - Math.exp(-dt / 420))),
        );
    if (flipped) uncertain = true;
    world[left] = {
      ...add(midpoint, half),
      visibility: world[left].visibility,
    };
    world[right] = {
      ...sub(midpoint, half),
      visibility: world[right].visibility,
    };
  }
  for (const [base, tip] of chains) {
    const old = sub(previous.world[tip], previous.world[base]);
    const actual = sub(current.world[tip], current.world[base]);
    const extent = length(old),
      sample = length(actual);
    if (extent < 0.01) continue;
    const hidden =
      current.world[tip].visibility < 0.26 ||
      sample < extent * 0.42 ||
      sample > extent * 1.8;
    const direction = sub(world[tip], world[base]);
    const axis =
      hidden || length(direction) < 0.005 ? unit(old) : unit(direction);
    const size = hidden
      ? extent
      : extent + (sample - extent) * (1 - Math.exp(-dt / 450));
    if (hidden) uncertain = true;
    world[tip] = {
      ...add(world[base], scale(axis, size)),
      visibility: current.world[tip].visibility,
    };
  }
  return { world, screen, uncertain };
}

// A single missed detection may hold the last *3D* pose very briefly. Do
// not apply that pose to the video overlay or extend the hold on each miss.
export type PoseSample = { pose: SwingPose; time: number; lastSeen: Pose };
export function trackFrame(
  previous: PoseSample | null,
  detected: SwingPose | null,
  time: number,
  rate: number,
) {
  const dt = previous ? time - previous.time : 0;
  const adjacent = previous && rate > 0 && dt > 0 && dt <= adjacentMs;
  if (!detected) {
    if (!adjacent || dt / rate > 180) return null;
    return { ...previous, held: true, transition: 0 };
  }
  return {
    time,
    pose: adjacent
      ? blendPose(previous.pose, detected, dt, previous.lastSeen)
      : detected,
    lastSeen: detected.world,
    held: false,
    transition: adjacent ? Math.min(dt / rate, 115) : 0,
  };
}
