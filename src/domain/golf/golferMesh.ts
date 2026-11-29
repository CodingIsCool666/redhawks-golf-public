import {
  cross,
  dot,
  length,
  mix,
  scale,
  sub,
  unit,
  type Point3,
  type Pose,
} from "./swingJoints";
import {
  frame,
  local,
  offset,
  up,
  type FigureSurface,
  type Basis,
} from "./figureSurface";
import { roundedTrace, type ClubDrawing } from "./swingTrace";
import { soleOffset } from "./swingFit";

const stone = 0xd2b79e;
const cap = 0x38445b;
const zero = { x: 0, y: 0, z: 0 };
const rest = {
  shoulder: { x: 0.1675, y: 0.476, z: 0 },
  elbow: { x: 0.313, y: 0.301, z: 0 },
  wrist: { x: 0.431, y: 0.197, z: 0.162 },
  hip: { x: 0.111, y: 0, z: 0 },
  knee: { x: 0.158, y: -0.417, z: 0.019 },
  ankle: { x: 0.22, y: -0.793, z: -0.014 },
};
function ramp(x: number) {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}
const backSegments = 7;
const bonesPerSide = 5;
const limbsStart = backSegments + 1;

// Each point of the fitted suit blends two adjacent transforms. Compute
// the weights once on the fixed, symmetric rest mesh, never on a video.
function binding(x: number, y: number, z: number) {
  const limb = limbsStart + (x < 0 ? bonesPerSide : 0);
  x = Math.abs(x);
  if (y < 0.107) {
    if (y < -0.6)
      return [
        limb + 3,
        limb + 4,
        ramp((-0.73 - y + Math.max(0, z) * 0.65) / 0.079),
      ];
    if (y < -0.2) return [limb + 2, limb + 3, ramp((-0.347 - y) / 0.145)];
    return [0, limb + 2, ramp((0.03 - y + 0.42 * (x - 0.103)) / 0.146)];
  }
  if (x > 0.193 || (x > 0.105 && y > 0.33)) {
    const elbow = (x - 0.313) * 0.69 + (0.301 - y) * 0.63 + z * 0.32;
    if (elbow > -0.09) return [limb, limb + 1, ramp((elbow + 0.072) / 0.144)];
    // The armhole curves towards the neck above the armpit.
    const edge = 0.161 - Math.max(0, y - 0.402) * 0.35;
    if (x > edge)
      return [
        backSegments,
        limb,
        ramp((x - edge) / (0.046 + 0.055 * ramp((y - 0.35) / 0.092))),
      ];
  }
  const position = backSegments * ramp((y - 0.037) / 0.381);
  const bone = Math.min(backSegments - 1, Math.floor(position));
  return [bone, bone + 1, position - bone];
}

export function readSuit(source: string) {
  const vertices: number[] = [],
    indices: number[] = [];
  // Ship only one half of the garment. Share vertices on the center
  // seam and reverse the winding on mirrored faces for smooth normals.
  const original: number[] = [],
    mirror: number[] = [];
  for (const line of source.split("\n")) {
    if (line.startsWith("v ")) {
      const [x = 0, y = 0, z = 0] = line.slice(2).split(" ").map(Number);
      const id = vertices.length / 6;
      original.push(id);
      mirror.push(x === 0 ? id : id + 1);
      vertices.push(x, y, z, ...binding(x, y, z));
      if (x !== 0) vertices.push(-x, y, z, ...binding(-x, y, z));
    } else if (line.startsWith("f ")) {
      const ids = line
        .slice(2)
        .trim()
        .split(" ")
        .map((n) => Number(n) - 1);
      for (const id of ids) indices.push(original[id]!);
      for (const id of ids.reverse()) indices.push(mirror[id]!);
    }
  }
  return {
    vertices: new Float32Array(vertices),
    indices: new Uint16Array(indices),
  };
}
export type Suit = ReturnType<typeof readSuit>;

type Transform = Basis & { origin: Point3 };
function apply(b: Basis, p: Point3) {
  return local(zero, b, p.x, p.y, p.z);
}
function anchored(axes: Basis, source: Point3, target: Point3): Transform {
  return { ...axes, origin: sub(target, apply(axes, source)) };
}
function aligned(vertical: Point3, side: Point3) {
  const normal = cross(side, vertical);
  return frame(length(normal) > 0.03 ? cross(normal, side) : vertical, side);
}

// Carry the parent's orientation through each elbow and knee to keep
// roll stable when a limb straightens. Stretch only along the bone.
function segment(
  parent: Basis,
  a: Point3,
  b: Point3,
  from: Point3,
  to: Point3,
  girth: number,
) {
  const dir = unit(sub(b, a)),
    axis = apply(parent, dir);
  const reach = sub(to, from);
  const target = length(reach) > 0.005 ? unit(reach) : axis;
  const c = dot(axis, target),
    v = cross(axis, target);
  const stretch = length(reach) / length(sub(b, a));
  // At a half turn the cross product vanishes. Use a perpendicular
  // axis and a proper rotation so the surface stays right side out.
  const halfTurn = c < -0.998 ? frame(axis, parent.x).x : null;
  const rotate = (p: Point3) => {
    const parallel = dot(p, axis);
    const radial = offset(p, axis, -parallel);
    const step = cross(v, radial);
    const swung = halfTurn
      ? offset(scale(radial, -1), halfTurn, 2 * dot(halfTurn, radial))
      : offset(offset(radial, step, 1), cross(v, step), 1 / (1 + c));
    return offset(scale(swung, girth), target, parallel * stretch);
  };
  const basis = {
    x: rotate(parent.x),
    y: rotate(parent.y),
    z: rotate(parent.z),
  };
  return { transform: anchored(basis, a, from), axes: frame(basis.y, basis.x) };
}

function neutralHead(
  mesh: FigureSurface,
  ears: Point3,
  pose: Pose,
  spine: Point3,
  chest: Point3,
) {
  const side = unit(sub(pose.leftEar, pose.rightEar)),
    gaze = unit(sub(pose.nose, ears));
  const crown = cross(gaze, side);
  const b = frame(
    length(crown) > 0.2 ? offset(unit(crown), gaze, -0.12) : spine,
    side,
  );
  const at = (y: number) => offset(ears, b.y, y);
  mesh.along(
    offset(chest, spine, 0.008),
    offset(at(-0.028), b.z, -0.012),
    [
      [0, 0.064, 0.073],
      [0.45, 0.056, 0.059],
      [0.78, 0.049, 0.055],
      [1, 0.046, 0.05],
    ],
    stone,
    b.x,
    28,
  );
  // A smooth jaw and crown give the head a readable orientation from
  // overhead as well as in profile. No inferred face or facial details.
  mesh.along(
    at(-0.112),
    at(0.123),
    [
      [0, 0, 0, 0.069],
      [0.02, 0.022, 0.024, 0.061],
      [0.07, 0.042, 0.046, 0.043],
      [0.145, 0.055, 0.066, 0.026],
      [0.25, 0.065, 0.084, 0.012],
      [0.355, 0.072, 0.096, 0.009],
      [0.46, 0.076, 0.101, 0.008],
      [0.55, 0.078, 0.102, 0.008],
      [0.66, 0.079, 0.098, 0.008],
      [0.74, 0.077, 0.092, 0.007],
      [0.825, 0.07, 0.081, 0.005],
      [0.9, 0.056, 0.064, 0.003],
      [0.955, 0.04, 0.046, 0.002],
      [0.988, 0.022, 0.026],
      [1, 0],
    ],
    stone,
    b.x,
    36,
  );
  // The cap makes head direction readable without drawing facial features.
  mesh.along(
    at(0.018),
    at(0.139),
    [
      [0, 0.077, 0.098, 0.007],
      [0.024, 0.085, 0.11, 0.008],
      [0.13, 0.086, 0.111, 0.008],
      [0.39, 0.084, 0.105, 0.006],
      [0.63, 0.076, 0.09, 0.006],
      [0.8, 0.06, 0.071, 0.004],
      [0.93, 0.039, 0.046],
      [1, 0],
    ],
    cap,
    b.x,
    28,
  );
  const visor = frame(offset(b.y, b.z, 0.13), b.x);
  mesh.oval(
    local(ears, b, 0, 0.019, 0.122),
    visor,
    0.081,
    0.006,
    0.061,
    cap,
    18,
  );
}
function hand(
  mesh: FigureSurface,
  wrist: Point3,
  knuckle: Point3,
  forearm: Basis,
  sign: number,
) {
  const delta = sub(knuckle, wrist);
  const down = length(delta) > 0.012 ? unit(delta) : forearm.y;
  const b = frame(down, forearm.x);
  const joint = offset(wrist, down, 0.076);
  mesh.oval(wrist, b, 0.028, 0.032, 0.028, stone, 16);
  mesh.along(
    wrist,
    joint,
    [
      [-0.28, 0.021, 0.021],
      [-0.11, 0.026, 0.024],
      [0.07, 0.027, 0.024],
      [0.55, 0.038, 0.027],
      [0.88, 0.039, 0.029],
      [1.13, 0.034, 0.026],
      [1.23, 0.022, 0.019],
      [1.25, 0],
    ],
    stone,
    b.x,
    16,
  );
  for (let j = 0; j < 4; j++) {
    mesh.oval(
      local(joint, b, sign * (j - 1.5) * 0.016, 0.004 - j * 0.001, 0.009),
      b,
      0.01,
      0.019,
      0.023,
      stone,
    );
  }
  mesh.oval(
    local(joint, b, 0.024 * sign, -0.019, 0.019),
    b,
    0.016,
    0.032,
    0.015,
    stone,
  );
}

function dress(mesh: FigureSurface, asset: Suit, bones: Transform[]) {
  const data = asset.vertices,
    faces = asset.indices,
    base = mesh.vertexCount;
  for (let i = 0; i < data.length; i += 6) {
    const x = data[i]!,
      y = data[i + 1]!,
      z = data[i + 2]!;
    const a = bones[data[i + 3]!]!,
      b = bones[data[i + 4]!]!,
      t = data[i + 5]!;
    const u = local(a.origin, a, x, y, z);
    const v = local(b.origin, b, x, y, z);
    mesh.garmentVertex(
      u.x + (v.x - u.x) * t,
      u.y + (v.y - u.y) * t,
      u.z + (v.z - u.z) * t,
      Math.abs(x),
      y,
    );
  }
  for (let i = 0; i < faces.length; i += 4)
    mesh.quad(
      base + faces[i]!,
      base + faces[i + 1]!,
      base + faces[i + 2]!,
      base + faces[i + 3]!,
    );
}

export function golferMesh(
  pose: Pose,
  mesh: FigureSurface,
  suit: Suit,
  drawing?: ClubDrawing | null,
) {
  mesh.reset();
  const hips = mix(pose.leftHip, pose.rightHip),
    chest = mix(pose.leftShoulder, pose.rightShoulder);
  const spine = unit(sub(chest, hips)),
    head = mix(pose.leftEar, pose.rightEar);
  const shoulders = aligned(
    spine,
    unit(sub(pose.leftShoulder, pose.rightShoulder)),
  );
  const pelvis = aligned(
    mix(up, spine, 0.33),
    unit(sub(pose.leftHip, pose.rightHip)),
  );
  const bones: Transform[] = [];
  const width = Math.min(
    1.23,
    Math.max(0.95, length(sub(pose.leftShoulder, pose.rightShoulder)) / 0.346),
  );
  for (let i = 0; i <= backSegments; i++) {
    const t = i / backSegments;
    const body = frame(
      mix(pelvis.y, shoulders.y, t),
      mix(pelvis.x, shoulders.x, t),
    );
    const widthScale = 1.04 + (width - 1.04) * t;
    bones.push(
      anchored(
        { x: scale(body.x, widthScale), y: body.y, z: scale(body.z, 1.04) },
        { x: 0, y: rest.shoulder.y * t, z: 0 },
        mix(hips, chest, t),
      ),
    );
  }
  function sideBones(s: "left" | "right", sign: number) {
    const reflect = (p: Point3) => ({ ...p, x: sign * p.x });
    const wrist = pose[`${s}Wrist`],
      elbow = pose[`${s}Elbow`],
      knee = pose[`${s}Knee`],
      ankle = pose[`${s}Ankle`];
    const arm = segment(
      shoulders,
      reflect(rest.shoulder),
      reflect(rest.elbow),
      pose[`${s}Shoulder`],
      elbow,
      1.39,
    );
    const forearm = segment(
      arm.axes,
      reflect(rest.elbow),
      reflect(rest.wrist),
      elbow,
      wrist,
      1.25,
    );
    const thigh = segment(
      pelvis,
      reflect(rest.hip),
      reflect(rest.knee),
      pose[`${s}Hip`],
      knee,
      1.02,
    );
    const calf = segment(
      thigh.axes,
      reflect(rest.knee),
      reflect(rest.ankle),
      knee,
      ankle,
      1.04,
    );
    const direction = unit(sub(pose[`${s}Toe`], pose[`${s}Heel`]));
    const foot = frame(direction, cross(up, direction));
    const shoe = { x: foot.x, y: scale(foot.z, -1), z: foot.y };
    bones.push(
      arm.transform,
      forearm.transform,
      thigh.transform,
      calf.transform,
      anchored(shoe, reflect(rest.ankle), ankle),
    );
    hand(mesh, wrist, pose[`${s}Hand`], forearm.axes, sign);
    const pad = local(ankle, shoe, 0, -0.076, 0.071);
    const bottom = ankle.y + soleOffset(direction);
    return { pad, bottom, direction };
  }
  const left = sideBones("left", 1),
    right = sideBones("right", -1);
  dress(mesh, suit, bones);
  neutralHead(mesh, head, pose, spine, chest);
  const floor = Math.min(left.bottom, right.bottom);
  const feet = mix(left.pad, right.pad);
  const origin = { x: feet.x, y: floor + 0.865, z: feet.z };

  const bodyCount = mesh.indexCount;
  function guide(a: Point3, b: Point3, c: number, overhang: number) {
    const l = mix(a, b, -overhang),
      r = mix(a, b, 1 + overhang);
    // A dark keyline keeps both guides readable over the shirt and belt.
    for (const [width, color] of [
      [0.0105, 0x152533],
      [0.0064, c],
    ] as const) {
      mesh.cord(l, r, width, color, 10);
      for (const p of [l, r])
        mesh.oval(
          p,
          frame(up),
          width + 0.008,
          width + 0.008,
          width + 0.008,
          color,
        );
    }
  }
  guide(pose.leftShoulder, pose.rightShoulder, 0x66efce, 0.22);
  guide(pose.leftHip, pose.rightHip, 0xffcc64, 0.38);
  const clubStart = mesh.indexCount;
  // A projected trace, drawn only at the original camera angle. Do not
  // imply that a side view can reveal the clubhead's distance to camera.
  if (drawing?.club) {
    const { grip, tip, clipped } = drawing.club;
    const trail = roundedTrace(drawing.trail);
    if (trail.length >= 3) {
      for (let i = 1; i < trail.length; i++) {
        const t = i / trail.length;
        const to = i === trail.length - 1 ? tip : trail[i]!;
        mesh.cord(
          trail[i - 1]!,
          to,
          0.003 + 0.005 * t,
          t < 0.25 ? 0x377f6b : t < 0.55 ? 0x49bc8e : 0x6bf4ab,
          8,
        );
      }
    }
    const handle = mix(grip, tip, -0.065);
    mesh.cord(handle, tip, 0.008, 0x1a2b38);
    mesh.cord(handle, tip, 0.0055, 0xcfe8f1);
    mesh.cord(handle, mix(grip, tip, 0.11), 0.009, 0x74afc4);
    if (!clipped) {
      const headAxes = frame(sub(tip, grip));
      mesh.oval(tip, headAxes, 0.034, 0.019, 0.018, 0x8affe0);
    }
  }
  return {
    ...mesh.finish(),
    clubStart,
    bodyCount,
    origin,
    floor,
    left,
    right,
    head,
    chest,
    hips,
  };
}
