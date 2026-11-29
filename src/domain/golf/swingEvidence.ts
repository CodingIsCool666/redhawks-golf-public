import { orderedMarks, type SwingMarks } from "./swing";
import type { MotionAnalysis } from "./swingMotion";
import { gripCenter, midpoint } from "./swingFit";
import type { PoseFrame, PosePass } from "./swingSequence";
import { parallelShaft, type ShaftReading } from "./delivery";

// Revisit a small number of exposures on either side of the motion peaks.
// Include address and follow-through so a single hand position is not proof.
export function checkTimes(
  m: SwingMarks,
  duration: number,
  clock: readonly number[] | null,
  wide: boolean,
) {
  const back = m.top - m.start,
    down = m.impact - m.top;
  const times = new Set<number>();
  function add(t: number) {
    const ms = Math.max(0, Math.min(duration - 1, Math.round(t)));
    const next = clock?.findIndex((f) => f > ms) ?? -1;
    times.add(
      clock?.length
        ? clock[Math.max(0, (next < 0 ? clock.length : next) - 1)]!
        : ms,
    );
  }
  if (wide) {
    for (let i = 0; i <= 9; i++) add(m.top - down * (4.6 - i * 0.4));
  } else
    for (const t of [-0.16, -0.055, 0, 0.06, 0.15, 0.31, 0.6, 0.78])
      add(m.start + t * back);
  for (const t of [-0.48, -0.24, -0.12, 0, 0.12, 0.24, 0.46])
    add(m.top + t * down);
  for (const t of [-0.36, -0.27, -0.2, -0.13, -0.07, 0, 0.07, 0.14, 0.32, 0.8])
    add(m.impact + t * down);
  add(m.delivery);
  return [...times].sort((a, b) => a - b);
}

function observe({ ms, pose, shaft }: PoseFrame, aspect: number) {
  if (!pose) return null;
  const p = pose.screen;
  const hip = midpoint(p, "Hip"),
    chest = midpoint(p, "Shoulder");
  const height = midpoint(p, "Ankle").y - p.nose.y;
  const gap = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.hypot((a.x - b.x) * aspect, a.y - b.y);
  if (
    height < 0.25 ||
    height > 1 ||
    chest.y >= hip.y ||
    Math.max(p.leftWrist.visibility, p.rightWrist.visibility) < 0.58 ||
    Math.max(p.leftHand.visibility, p.rightHand.visibility) < 0.5 ||
    gap(p.leftWrist, p.rightWrist) > height * 0.22 ||
    gap(p.leftHand, p.rightHand) > height * 0.18
  )
    return null;
  const wrist = midpoint(p, "Wrist"),
    grip = gripCenter(p);
  const x = ((0.65 * grip.x + 0.35 * wrist.x - hip.x) * aspect) / height;
  const y = (0.65 * grip.y + 0.35 * wrist.y - hip.y) / height;
  const shoulder = (chest.y - hip.y) / height;
  const tip = shaft && !shaft.clipped ? shaft.tip : null;
  const dx = tip ? (tip.x - grip.x) * aspect : 0;
  const reading: ShaftReading | undefined =
    tip && Math.abs(dx) > 0.08
      ? {
          slope: (tip.y - grip.y) / dx,
          length: gap(tip, grip),
          height: (grip.y + tip.y) / 2,
          tip: true,
        }
      : undefined;
  return { ms, x, y, hip, height, shoulder, tip, reading };
}
type Reading = NonNullable<ReturnType<typeof observe>>;

// A return to the address end of the arc is more specific than low image
// activity. Demand real displacement on both sides of the low point.
function closestContact(
  result: MotionAnalysis,
  window: SwingMarks,
  setup: Reading,
  aspect: number,
) {
  const points = result.heads ?? [];
  const limit = Math.min(145, (window.impact - window.top) * 0.23);
  const tip = setup.tip;
  if (!tip || tip.y < setup.hip.y + 0.28 * setup.height) return null;
  const candidates = points.filter(
    (p) => Math.abs(p.ms - window.impact) < limit * 1.7,
  );
  const dist = (a: typeof tip, b: typeof tip) =>
    Math.hypot((a.x - b.x) * aspect, a.y - b.y);
  const near = candidates.filter(
    (p) =>
      Math.abs(p.ms - window.impact) <= limit &&
      dist(p, tip) < setup.height * 0.095,
  );
  return (
    near
      .filter((p) => {
        const passing = (q: typeof p) =>
          Math.abs(q.ms - p.ms) < 115 &&
          dist(q, p) > 0.024 &&
          q.y < p.y + 0.025;
        return (
          candidates.some((q) => q.ms < p.ms && passing(q)) &&
          candidates.some((q) => q.ms > p.ms && passing(q))
        );
      })
      .sort(
        (a, b) =>
          dist(a, tip) - dist(b, tip) ||
          Math.abs(a.ms - window.impact) - Math.abs(b.ms - window.impact),
      )[0]?.ms ?? null
  );
}

export function corroborate(
  result: MotionAnalysis,
  pass: PosePass,
  duration: number,
): MotionAnalysis {
  const m = result.marks ?? result.candidate;
  if (!m) return result;
  const down = m.impact - m.top;
  const frames = pass.frames
    .map((f) => observe(f, pass.aspect))
    .filter((r) => r !== null);
  if (frames.length < 7) return result;
  const zone = (ms: number, radius: number) =>
    frames.filter((f) => Math.abs(f.ms - ms) <= radius);
  const turns = zone(m.top, down * 0.29).filter((f) => f.y < f.shoulder + 0.11);
  const top = turns.sort(
    (a, b) => a.y - b.y || Math.abs(a.ms - m.top) - Math.abs(b.ms - m.top),
  )[0];
  const strike = zone(m.impact, down * 0.18).find((f) => f.y > -0.12);
  if (!top || !strike || strike.y - top.y < 0.29) return result;
  // Reject a different person walking through the frame, a split grip
  // and a hand which never reversed direction around the transition.
  const same = (f: Reading) =>
    Math.abs(f.height / strike.height - 1) < 0.32 &&
    Math.hypot((f.hip.x - strike.hip.x) * pass.aspect, f.hip.y - strike.hip.y) <
      strike.height * 0.34;
  if (!same(top)) return result;
  const lead = frames.filter((f) => same(f) && f.ms < top.ms - down * 0.32);
  const setup = lead.find((f) => f.y > -0.065);
  const rising = lead.some(
    (f) => setup && f.ms > setup.ms && f.y < -0.085 && f.y > top.y + 0.04,
  );
  const dropping = frames.some(
    (f) =>
      same(f) &&
      f.ms > top.ms &&
      f.ms < strike.ms &&
      f.y > top.y + 0.06 &&
      f.y < strike.y - 0.035,
  );
  if (!setup || !rising || !dropping) return result;
  const away = (f: Reading) => Math.hypot(f.x - setup.x, f.y - setup.y);
  const lastStill = lead.findLast((f) => f.y > -0.08 && away(f) < 0.045);
  const moving =
    lastStill && lead.some((f) => f.ms > lastStill.ms && away(f) > 0.085);
  const uncertain = !result.marks || result.missingStart;
  if (
    uncertain &&
    (!lastStill ||
      lastStill.ms === setup.ms ||
      !moving ||
      !frames.some((f) => same(f) && f.ms > m.impact && f.y < strike.y - 0.09))
  )
    return result;
  let start = uncertain && lastStill && moving ? lastStill.ms : m.start;
  // The hands can look stationary after the club has left the ball.
  // Prefer the first supported sweep to a later wrist-only departure.
  const heads = (result.heads ?? []).filter(
    (p) =>
      Math.abs(p.ms - start) < down * 0.35 &&
      p.y > setup.hip.y + 0.24 * setup.height,
  );
  const leave = heads.find((p, i) =>
    heads
      .slice(i + 1, i + 6)
      .some(
        (q) =>
          q.ms - p.ms < 120 &&
          Math.hypot((q.x - p.x) * pass.aspect, q.y - p.y) > 0.027,
      ),
  );
  if (leave && !uncertain && leave.ms <= m.start + 35) start = leave.ms;
  const contact = closestContact(result, m, setup, pass.aspect);
  const low = zone(m.impact, down * 0.14)
    .filter(same)
    .sort((a, b) => b.y - a.y)[0];
  const crossed =
    low &&
    frames.some(
      (p) =>
        same(p) &&
        p.ms < low.ms &&
        low.ms - p.ms <= 0.23 * down &&
        p.y < low.y - 0.034,
    ) &&
    frames.some(
      (p) =>
        same(p) &&
        p.ms > low.ms &&
        p.ms - low.ms <= 0.23 * down &&
        p.y < low.y - 0.034,
    );
  // When the downswing points into the camera, use a supported low
  // wrist reversal to refine a broad motion peak by at most one bin.
  const impact =
    contact ??
    (low && crossed && Math.abs(low.ms - m.impact) <= 35 && low.y > 0.08
      ? low.ms
      : m.impact);
  // Only move Top for a distinct higher grip on a nearby sampled frame.
  const nominal = turns.find(
    (t) => Math.abs(t.ms - m.top) <= Math.max(18, down * 0.045),
  );
  const turn =
    nominal &&
    nominal.y - top.y > 0.022 &&
    Math.abs(top.ms - m.top) <= down * 0.19
      ? top.ms
      : m.top;
  const level = parallelShaft(
    frames.filter(same).map((f) => ({ to: f.ms, shaft: f.reading })),
    turn,
    impact,
  );
  const delivery = result.parallel ? m.delivery : (level ?? m.delivery);
  const marks = orderedMarks([start, turn, delivery, impact], duration);
  if (!marks || turn - start < (impact - turn) * 1.2) return result;
  return {
    ...result,
    marks,
    missingStart: false,
    parallel: !!result.parallel || level !== null,
  };
}
