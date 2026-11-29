import { midpoint } from "./swingFit";
import type { Pose } from "./swingJoints";

type XY = { x: number; y: number };

// All angles are in the plane of the recording. Geometry uses square
// pixels. Screen fractions alone would change the angles on portrait clips.
export function jointAngles(pose: Pose, aspect: number) {
  const point = ({ x, y }: XY) => ({ x: x * 400 * aspect, y: y * 400 });
  const shoulders = point(midpoint(pose, "Shoulder")),
    hips = point(midpoint(pose, "Hip"));
  const torso = Math.hypot(shoulders.x - hips.x, shoulders.y - hips.y);
  const tilt =
    torso > 36 &&
    Math.min(
      pose.leftShoulder.visibility,
      pose.rightShoulder.visibility,
      pose.leftHip.visibility,
      pose.rightHip.visibility,
    ) > 0.55
      ? Math.round(
          (Math.atan2(Math.abs(shoulders.x - hips.x), hips.y - shoulders.y) *
            180) /
            Math.PI,
        )
      : null;
  const knees = (["left", "right"] as const).flatMap((side) => {
    const hip = pose[`${side}Hip`],
      knee = pose[`${side}Knee`],
      ankle = pose[`${side}Ankle`];
    const score = Math.min(hip.visibility, knee.visibility, ankle.visibility);
    if (
      score < 0.54 ||
      [hip, knee, ankle].some(
        (p) => p.x <= 0 || p.x >= 1 || p.y <= 0 || p.y >= 1,
      )
    )
      return [];
    const a = point(hip),
      b = point(knee),
      c = point(ankle);
    const upper = Math.hypot(a.x - b.x, a.y - b.y),
      lower = Math.hypot(c.x - b.x, c.y - b.y);
    const radius = Math.min(17, upper * 0.32, lower * 0.32);
    if (radius < 7) return [];
    const start = Math.atan2(a.y - b.y, a.x - b.x),
      end = Math.atan2(c.y - b.y, c.x - b.x);
    const arc = Math.atan2(Math.sin(end - start), Math.cos(end - start));
    const at = (v: number) =>
      [b.x + radius * Math.cos(v), b.y + radius * Math.sin(v)].join(" ");
    return [
      {
        ...b,
        side,
        score,
        angle: Math.round((Math.abs(arc) * 180) / Math.PI),
        path: `M${at(start)} A${radius} ${radius} 0 0 ${arc > 0 ? 1 : 0} ${at(end)}`,
      },
    ];
  });
  if (
    knees.length === 2 &&
    Math.hypot(knees[0]!.x - knees[1]!.x, knees[0]!.y - knees[1]!.y) < 14
  ) {
    knees.splice(knees[0]!.score < knees[1]!.score ? 0 : 1, 1);
  }
  return { tilt, hips, shoulders, knees, torso };
}

type KneeSample = {
  ms: number;
  left: number | null;
  right: number | null;
};

// One point per 1/30 second of this playback pass. A seek clears the
// plot, and a missing or obscured knee starts a new path for that side.
export function kneePlot() {
  const samples: KneeSample[] = [];
  return (
    ms: number,
    duration: number,
    angles: ReturnType<typeof jointAngles> | null,
  ) => {
    const last = samples.at(-1);
    if (last && ms < last.ms) samples.length = 0;
    const point: KneeSample = { ms, left: null, right: null };
    for (const knee of angles?.knees ?? []) point[knee.side] = knee.angle;
    if (
      last &&
      ms >= last.ms &&
      Math.round(last.ms * 0.03) === Math.round(ms * 0.03)
    )
      samples.pop();
    samples.push(point);
    if (samples.length > 901) samples.shift();
    const path = (side: "left" | "right") => {
      let prior: number | null = null;
      let d = "";
      for (const p of samples) {
        const value = p[side];
        if (value === null) {
          prior = null;
          continue;
        }
        const command = prior !== null && p.ms - prior <= 110 ? "L" : "M";
        const x = (400 * p.ms) / Math.max(1, duration);
        d +=
          command + x.toFixed(1) + " " + (30 - (value * 28) / 180).toFixed(1);
        prior = p.ms;
      }
      return d;
    };
    return { left: path("left"), right: path("right") };
  };
}
