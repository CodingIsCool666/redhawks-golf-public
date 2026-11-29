import { mix, type Pose } from "./swingJoints";
import type { SwingGuides } from "./swingGuides";

export type BodyGuides = { head: SwingGuides["head"]; hip: number | null };
type Silhouette = { width: number; height: number; data: Float32Array };

// Scan back from inside the pelvis. Reject crops, holes in the mask and
// unstable edges instead of using the anatomical hip as the clothing edge.
function hipEdge(
  { data, width, height }: Silhouette,
  center: { x: number; y: number },
  back: number,
  stature: number,
) {
  if (data.length !== width * height) return null;
  const body = stature * height;
  const edges: number[] = [];
  const start = Math.round(center.x * width);
  for (let row = -4; row <= 4; row++) {
    const y = Math.round(center.y * height + row * body * 0.012);
    if (y < 0 || y >= height) continue;
    let x = start;
    while (x > 0 && x < width - 1 && (data[y * width + x] ?? 0) >= 0.5)
      x += back;
    const offset = Math.abs(x - start);
    if (
      x > 0 &&
      x < width - 1 &&
      offset >= body * 0.035 &&
      offset < body * 0.18
    )
      edges.push(x);
  }
  if (edges.length < 6) return null;
  edges.sort((a, b) => a - b);
  if (edges[edges.length - 2]! - edges[1]! > body * 0.045) return null;
  return edges[Math.floor(edges.length / 2)]! / width;
}

export function findBodyGuides(
  pose: Pose,
  aspect: number,
  mask?: Silhouette,
): BodyGuides | null {
  const {
    leftEar,
    rightEar,
    nose,
    leftShoulder,
    rightShoulder,
    leftHip,
    rightHip,
  } = pose;
  const pelvis = mix(leftHip, rightHip);
  const shoulders = mix(leftShoulder, rightShoulder);
  const ears = mix(leftEar, rightEar);
  const stature = Math.max(pose.leftAnkle.y, pose.rightAnkle.y) - ears.y;
  const torso = pelvis.y - shoulders.y;
  if (!(
    aspect > 0 &&
    Number.isFinite(aspect) &&
    stature > 0.23 &&
    stature < 1 &&
    torso > stature * 0.16 &&
    torso < stature * 0.52 &&
    nose.visibility > 0.55
  ))
    return null;

  // Ear midpoint stays close to the skull center when the golfer looks down.
  // Keep the reference round in video space even on a tall phone recording.
  const radius = stature * 0.09;
  const x = ears.x * 0.85 + nose.x * 0.15;
  const y = ears.y - stature * 0.013;
  const head =
    Math.max(leftEar.visibility, rightEar.visibility) > 0.62 &&
    Math.abs(ears.y - nose.y) < stature * 0.14 &&
    x > radius / aspect &&
    x < 1 - radius / aspect &&
    y > radius &&
    y < shoulders.y
      ? { x, y, radius }
      : null;

  // Establish which side is the back from the golfer's bend. This works for
  // mirrored clips. A face-on or upright stance does not establish a side.
  const lean = (shoulders.x - pelvis.x) * aspect;
  const side =
    Math.abs(leftShoulder.x - rightShoulder.x) * aspect < 0.15 * stature &&
    Math.abs(lean) > 0.055 * stature &&
    (nose.x - pelvis.x) * aspect * Math.sign(lean) > 0.1 * stature;
  const hip =
    mask && side && Math.min(leftHip.visibility, rightHip.visibility) > 0.55
      ? hipEdge(mask, pelvis, -Math.sign(lean), stature)
      : null;
  return head || hip !== null ? { head, hip } : null;
}
