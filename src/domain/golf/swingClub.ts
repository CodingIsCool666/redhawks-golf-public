import { gripCenter, imageScale, midpoint, type FittedPose } from "./swingFit";
import { sub, type Point3, type SwingPose } from "./swingJoints";

type Point = { x: number; y: number };
export type Shaft = { tip: Point; clipped: boolean };
export type Club = { tip: Point3; grip: Point3; clipped: boolean };

// Scan out from the two hands for a thin shaft, including on stills where
// motion subtraction has no background. Evidence must extend along a line
// with contrast on BOTH sides. Never project a head past the last evidence.
export function findShaft(
  image: { data: Uint8ClampedArray; width: number; height: number },
  pose: SwingPose,
): Shaft | null {
  const { screen: p } = pose;
  const { width: w, height: h, data } = image;
  if (Math.max(p.leftHand.visibility, p.rightHand.visibility) < 0.36)
    return null;
  const unit = h / imageScale(pose, w / h);
  const hands = gripCenter(p),
    x = hands.x * w,
    y = hands.y * h;
  if (
    unit < 52 ||
    Math.hypot(
      (p.leftHand.x - p.rightHand.x) * w,
      (p.leftHand.y - p.rightHand.y) * h,
    ) >
      unit * 0.215
  )
    return null;
  const limbs = (["left", "right"] as const).flatMap((s) => {
    const path = [
      "Shoulder",
      "Elbow",
      "Wrist",
      "Hip",
      "Knee",
      "Ankle",
      "Shoulder",
      "Hip",
    ] as const;
    return [0, 1, 3, 4, 6].map((i) => {
      const a = p[`${s}${path[i]!}`],
        b = p[`${s}${path[i + 1]!}`];
      const u = w * (b.x - a.x),
        v = h * (b.y - a.y);
      return {
        u,
        v,
        x: a.x * w,
        y: a.y * h,
        len: Math.hypot(u, v),
        radius: unit * (i === 6 ? 0.151 : 0.102),
      };
    });
  });
  const gray = new Uint8Array(w * h);
  for (let i = 0; i < gray.length; i++)
    gray[i] = (data[4 * i]! + 2 * data[4 * i + 1]! + data[4 * i + 2]!) >> 2;
  const spacing = Math.max(2, Math.round(unit * 0.016));
  const side = Math.max(3, Math.round(unit * 0.017));
  const skip = Math.max(1, Math.round(unit * 0.007));
  const offsets = Math.min(11, Math.ceil((unit * 0.07) / skip));
  const max = Math.round(unit * 1.14),
    first = Math.round(unit * 0.1);
  let best = 0,
    tip: Point | undefined,
    clipped = false,
    second = 0,
    bestAngle = 0;
  for (let a = 0; a < 360; a++) {
    const angle = (a * Math.PI) / 180,
      dx = Math.cos(angle),
      dy = Math.sin(angle);
    const vertical = Math.abs(dy) > Math.abs(dx);
    const stride = vertical ? 1 : w;
    const border = side + skip + 1;
    const sideIndex = stride * side;
    const scoreAt = (i: number) => {
      const m = gray[i]!,
        b = gray[i - sideIndex]!,
        c = gray[i + sideIndex]!;
      return Math.max(m - Math.max(b, c), Math.min(b, c) - m);
    };
    let angleScore = 0,
      end = 0,
      off = 0,
      edge = false;
    // The tracker estimates a point on the glove. A club at the top
    // can cross the other edge of that hand, especially in profile.
    for (let k = -offsets; k <= offsets; k++) {
      const u = x - dy * k * skip,
        v = y + dx * k * skip;
      let hits = 0,
        start = 0,
        strength = 0,
        last = 0,
        run = 0,
        solid = 0;
      for (let d = first; d < max; d += spacing) {
        const px = Math.round(u + dx * d),
          py = Math.round(v + dy * d);
        if (px < border || py < border || px >= w - border || py >= h - border)
          break;
        const i = py * w + px;
        const evidence = Math.max(
          scoreAt(i),
          scoreAt(i - stride),
          scoreAt(i + stride),
        );
        if (evidence >= 10) {
          if (!hits) start = d;
          last = d;
          hits++;
          strength += Math.min(65, evidence);
          if (++run >= 3) solid = d;
        } else run = 0;
        if ((!hits && d > unit * 0.24) || (hits && d - last > unit * 0.115))
          break;
      }
      const span = last - start + spacing;
      const density = (hits * spacing) / span;
      if (
        span < unit * (Math.abs(k) > 7 ? 0.43 : 0.28) ||
        solid < unit * 0.42 ||
        density < 0.65 ||
        strength / hits < 18
      )
        continue;
      // Reject a bright edge which follows a sleeve or trouser seam.
      const touchesBody = (d: number) =>
        limbs.some((bone) => {
          const x0 = u + dx * d - bone.x,
            y0 = v + dy * d - bone.y;
          const along = Math.min(
            1,
            Math.max(
              0,
              (x0 * bone.u + y0 * bone.v) / (bone.len * bone.len || 1),
            ),
          );
          return (
            (x0 - bone.u * along) ** 2 + (y0 - bone.v * along) ** 2 <
            bone.radius ** 2
          );
        });
      if (
        touchesBody(solid) ||
        (touchesBody(solid * 0.76) && touchesBody(solid * 0.51))
      )
        continue;
      if (last - solid > unit * 0.048) last = solid;
      const score =
        hits *
        density *
        (1 + strength / (hits * 90)) *
        (1 - 0.035 * Math.abs(k));
      if (score > angleScore) {
        angleScore = score;
        end = last;
        off = k * skip;
        const px = u + dx * last,
          py = v + dy * last;
        edge = Math.min(px, py, w - px, h - py) < border + spacing * 2;
      }
    }
    if (!angleScore) continue;
    const distinct =
      Math.abs(Math.sin(((a - bestAngle) * Math.PI) / 360)) > 0.1;
    if (angleScore > best) {
      if (distinct) second = best;
      best = angleScore;
      bestAngle = a;
      tip = {
        x: (x + dx * end - dy * off) / w,
        y: (y + dy * end + dx * off) / h,
      };
      clipped = edge;
    } else if (distinct) second = Math.max(second, angleScore);
  }
  return tip && second < best * 0.86 ? { tip, clipped } : null;
}

// A single recording gives a projected shaft only. Keep it parallel to
// the camera plane through the grip instead of guessing depth or clubface.
export function projectClub(
  pose: SwingPose,
  fit: FittedPose,
  aspect: number,
  shaft: Shaft | null,
): Club | null {
  if (!shaft || !fit.gripping) return null;
  // Keep the measured end independent of elbow and wrist corrections.
  // The handle follows the fitted hands and the tip follows the image.
  const hips = midpoint(pose.screen, "Hip");
  const grip = midpoint(fit.world, "Hand");
  const tip = {
    x: (shaft.tip.x - hips.x) * aspect * fit.scale,
    y: (hips.y - shaft.tip.y) * fit.scale,
    z: grip.z,
  };
  const diff = sub(tip, grip);
  if (Math.hypot(diff.x, diff.y) > 1.33) return null;
  return { tip, grip, clipped: shaft.clipped };
}
