import { describe, expect, it } from "vitest";
import {
  bodyPoint,
  inSampleRange,
  figureAt,
  matchSwings,
  passTimes,
  prepareFigure,
  type PosePass,
} from "../../src/domain/golf/swingSequence";
import { fixtureGolfer } from "../fixtures/golfer";
const marks = { start: 123, top: 1419, delivery: 1637, impact: 1719 };
function sample(scale = 1) {
  const frames = Object.values(marks).map((ms) => {
    const pose = fixtureGolfer();
    for (const joint of Object.values(pose.screen)) {
      joint.x = joint.x * scale + 0.25 * (1 - scale);
      joint.y = joint.y * scale + 0.4 * (1 - scale);
    }
    return { ms, pose, shaft: null };
  });
  return { aspect: 0.8, frames };
}
describe("local swing pass", () => {
  it("samples every mark exactly, caps work, and focuses on the downswing", () => {
    const t = passTimes(30000, marks);
    expect(t).toEqual([...new Set(t)].sort((a, b) => a - b));
    expect(t.length).toBeLessThanOrEqual(61);
    expect(t).toEqual(expect.arrayContaining(Object.values(marks)));
    expect(passTimes(30000, marks, true)).toEqual(Object.values(marks));
    expect(passTimes(30000)).toHaveLength(61);
    expect(passTimes(1720, marks).at(-1)).toBe(1719);
  });
  it("keeps a traceable window around long lead-ins and very slow swings", () => {
    const raw = passTimes(30000, undefined, false, 18000);
    expect(raw).toHaveLength(61);
    expect(
      inSampleRange(
        raw.map((ms) => ({ ms })),
        18054,
      ),
    ).toBe(true);
    expect(
      inSampleRange(
        raw.map((ms) => ({ ms })),
        3000,
      ),
    ).toBe(false);
    const slow = { start: 1000, top: 9211, delivery: 10143, impact: 10762 };
    const times = passTimes(20500, slow);
    expect(times.length).toBeLessThanOrEqual(61);
    expect(times).toEqual(expect.arrayContaining(Object.values(slow)));
    expect(
      inSampleRange(
        times.map((ms) => ({ ms })),
        10610,
      ),
    ).toBe(true);
    expect(
      inSampleRange(
        times.map((ms) => ({ ms })),
        2450,
      ),
    ).toBe(false);
  });
  it("matches framing from the setup and finds a visible position change", () => {
    const a = sample(),
      b = sample(0.8);
    const fit = matchSwings(a, b);
    expect(fit?.scale).toBeCloseTo(1.25);
    expect(fit?.largest).toBeNull();
    const delivery = b.frames[2]?.pose.screen;
    if (!delivery) throw new Error("fixture");
    delivery.leftHand.x += 0.11;
    delivery.rightHand.x += 0.11;
    expect(matchSwings(a, b)?.largest).toMatchObject({
      part: "Hands",
      key: "delivery",
    });
    delivery.rightHand.x -= 0.45;
    expect(bodyPoint(delivery, "Hands")).toBeNull();
    expect(matchSwings(a, b)?.largest).toBeNull();
  });
  it("rejects a missing or incompatible setup without inventing a change", () => {
    const a = sample(),
      b = sample();
    const p = b.frames[0]?.pose.screen;
    if (!p) throw new Error("fixture");
    p.nose.visibility = 0.13;
    expect(matchSwings(a, b)).toBeNull();
    p.nose.visibility = 1;
    p.leftAnkle.x = p.rightAnkle.x;
    expect(matchSwings(a, b)).toBeNull();
    expect(matchSwings(a, { aspect: 1, frames: [] })).toBeNull();
  });
  it("only interpolates between adjacent tracked exposures and does not alter source poses", () => {
    const pass: PosePass = {
      aspect: 0.8,
      frames: [0, 30, 60, 90, 120, 310].map((ms) => ({
        ms,
        pose: ms === 90 ? null : fixtureGolfer(),
        shaft: null,
      })),
    };
    const prior = structuredClone(pass);
    const series = prepareFigure(pass);
    expect(figureAt(series, 30)?.pose.leftHip).toBeDefined();
    expect(figureAt(series, 45)?.pose.leftHip).toBeDefined();
    for (const ms of [-1, 81, 90, 100, 220, 400])
      expect(figureAt(series, ms)).toBeNull();
    expect(pass).toEqual(prior);
  });
});
