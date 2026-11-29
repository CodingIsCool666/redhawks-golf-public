import { describe, it, expect } from "vitest";
import { checkTimes, corroborate } from "../../src/domain/golf/swingEvidence";
import type { PosePass } from "../../src/domain/golf/swingSequence";
import { fixtureGolfer } from "../fixtures/golfer";

const marks = { start: 420, top: 1300, delivery: 1530, impact: 1600 };
function observed(): PosePass {
  return {
    aspect: 0.8,
    frames: [
      [320, 0.54],
      [445, 0.54],
      [675, 0.35],
      [900, 0.29],
      [1220, 0.18],
      [1300, 0.19],
      [1450, 0.31],
      [1530, 0.46],
      [1600, 0.54],
      [1680, 0.4],
      [1790, 0.19],
    ].map(([ms, y]) => {
      const pose = fixtureGolfer();
      for (const k of [
        "leftWrist",
        "rightWrist",
        "leftHand",
        "rightHand",
      ] as const)
        pose.screen[k].y = y!;
      return { ms: ms!, pose, shaft: null };
    }),
  };
}
describe("secondary swing evidence", () => {
  it("bounds the check to actual exposures in the selected clip", () => {
    const clock = Array.from({ length: 100 }, (_, i) => i * 20);
    for (const wide of [true, false]) {
      const times = checkTimes(marks, 2000, clock, wide);
      expect(times.length).toBeLessThanOrEqual(28);
      expect(times.every((t) => clock.includes(t))).toBe(true);
      expect(times).toEqual([...new Set(times)].sort((a, b) => a - b));
    }
  });
  it("recovers a missed takeaway only with a stable setup, reversal, drop and finish", () => {
    const result = { marks: null, motion: [], candidate: marks };
    const pass = observed();
    expect(corroborate(result, pass, 2000).marks).toEqual({
      ...marks,
      start: 445,
    });
    const partial = { ...result, marks, missingStart: true };
    expect(corroborate(partial, pass, 2000).missingStart).toBe(false);
    for (const { pose } of pass.frames)
      if (pose) pose.screen.leftWrist.x = 0.04;
    expect(corroborate(result, pass, 2000)).toBe(result);
    expect(corroborate(partial, pass, 2000)).toBe(partial);
  });
  it("does not recover a takeaway from a single low hand reading", () => {
    const result = { marks: null, motion: [], candidate: marks };
    const pass = observed();
    pass.frames.shift();
    expect(corroborate(result, pass, 2000)).toBe(result);
  });
  it("uses measured head travel at the address point without changing a confirmed Delivery", () => {
    const result = {
      marks,
      motion: [],
      parallel: true,
      heads: [
        { ms: 1560, x: 0.34, y: 0.73 },
        { ms: 1585, x: 0.5, y: 0.85 },
        { ms: 1620, x: 0.61, y: 0.77 },
      ],
    };
    const pass = observed();
    pass.frames[0]!.shaft = { tip: { x: 0.5, y: 0.85 }, clipped: false };
    expect(corroborate(result, pass, 2000).marks).toEqual({
      ...marks,
      impact: 1585,
    });
    result.heads.pop();
    expect(corroborate(result, pass, 2000).marks).toEqual(marks);
  });
  it("leaves unsupported candidates empty and respects a quiet clip", () => {
    const result = { marks: null, motion: [], candidate: marks };
    const pass = observed();
    for (const frame of pass.frames) frame.pose = fixtureGolfer();
    expect(corroborate(result, pass, 2000)).toBe(result);
    expect(
      corroborate({ marks: null, motion: [] }, observed(), 2000).marks,
    ).toBeNull();
  });
});
