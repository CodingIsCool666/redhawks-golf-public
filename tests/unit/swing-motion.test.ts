import {
  clearSwing,
  swingWindow,
  watchSwing,
} from "../../src/domain/golf/swingReplay";
import { describe, expect, it } from "vitest";
import {
  analyzeMotion,
  measureMotion,
  type MotionSample,
} from "../../src/domain/golf/swingMotion";
function sequence(factor = 1, stride = 1) {
  const samples: MotionSample[] = [];
  const frames = 420 * factor;
  // Synthetic two-way sweep with a long still lead-in, a bigger finish
  // than impact and a jolt when the recording ends.
  for (let i = stride; i <= frames; i += stride) {
    let high = 0,
      middle = 0,
      low = 0;
    for (let j = i - stride; j < i; j++) {
      const t = (j - 180 * factor) / factor;
      if (t >= 0 && t < 10) low += 12;
      if (t >= 8 && t < 18) middle += 11;
      if (t >= 14 && t < 25) high += 13;
      if (t >= 28 && t < 33) high += 29;
      if (t >= 32 && t < 37) middle += 17;
      if (t >= 34 && t < 38) low += 30;
      if (t >= 39 && t < 50) high += 45;
      if (j > frames - 4) {
        high += 100;
        middle += 100;
        low += 100;
      }
    }
    samples.push({
      from: Math.round(((i - stride) * 1000) / 30),
      to: Math.round((i * 1000) / 30),
      high,
      middle,
      low,
    });
  }
  return samples;
}
describe("automatic swing moments", () => {
  it.each([
    [1, 1],
    [1, 2],
    [1, 3],
    [2, 1],
    [2, 3],
  ])(
    "finds the sweep at %ix duration sampling every %i frames",
    (speed, stride) => {
      const scale = speed ?? 1;
      const { marks, motion } = analyzeMotion(
        sequence(scale, stride),
        14000 * scale,
      );
      expect(motion.length).toBeLessThanOrEqual(900);
      expect(marks).not.toBeNull();
      if (marks) {
        expect(Math.abs(marks.start / scale - 6000)).toBeLessThan(100);
        expect(Math.abs(marks.top / scale - 6900)).toBeLessThan(100);
        expect(Math.abs(marks.delivery / scale - 7130)).toBeLessThan(100);
        expect(Math.abs(marks.impact / scale - 7200)).toBeLessThan(100);
      }
    },
  );
  it("leaves a flat clip, a single burst and insufficient or discontinuous input unmarked", () => {
    const samples = sequence();
    for (const input of [
      [],
      samples.slice(0, 10),
      samples.map((s) => ({ ...s, high: 3, low: 3, middle: 3 })),
      samples.map((s) => ({ ...s, high: 0 })),
      samples.map((s) => ({ ...s, from: s.to - 300 })),
    ]) {
      expect(analyzeMotion(input, 14000).marks).toBeNull();
    }
    for (const duration of [599, 30001, NaN, Infinity])
      expect(analyzeMotion(samples, duration)).toEqual({
        marks: null,
        motion: [],
      });
  });
  it("isolates one swing with setup and finish in a long take and stops after follow-through", () => {
    const data = sequence();
    const m = clearSwing(data, 14000);
    expect(m).toBeTruthy();
    const range = swingWindow(m!, 14000);
    expect(range.from).toBeGreaterThan(5000);
    expect(range.from).toBeLessThan(m!.start);
    expect(range.to).toBeGreaterThan(8000);
    expect(range.to).toBeLessThan(9000);
    expect(swingWindow({ ...m!, start: 30 }, 7400)).toEqual({
      from: 0,
      to: 7399,
    });
    const check = watchSwing();
    const stop = data.find((s) => check(s));
    expect(stop?.to).toBeGreaterThan(8000);
    expect(stop?.to).toBeLessThan(9000);
    const still = watchSwing();
    expect(data.some((s) => still({ ...s, low: 0 }))).toBe(false);
    expect(
      clearSwing(
        data.filter((s) => s.to < 6400 || s.from > 6800),
        14000,
      ),
    ).toBeNull();
  });
  it("counts off-center changes and discounts camera movement", () => {
    const width = 200,
      height = 300;
    const still = Uint8Array.from(
      { length: width * height },
      (_, i) => ((i % width) * 53) % 200,
    );
    const shifted = Uint8Array.from(still, (_, i) => still[i - 1] ?? 0);
    const read = (gray: Uint8Array) =>
      measureMotion({ width, height, gray }, still, 0, 33);
    expect(read(shifted)).toMatchObject({ high: 0, low: 0, middle: 0 });
    for (let row = 10; row < 40; row++)
      shifted.fill(255, row * width + 12, row * width + 18);
    expect(read(shifted).high).toBeGreaterThan(0);
    expect(read(shifted).low).toBe(0);
  });
});
