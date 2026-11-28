import { describe, expect, it } from "vitest";
import {
  orderedMarks,
  pairedTime,
  referencePosition,
  swingPoints,
  timing,
  timingDifference,
} from "../../src/domain/golf/swing";

const a = { start: 400, top: 1200, delivery: 1440, impact: 1520 };
const b = { start: 100, top: 1000, delivery: 1300, impact: 1390 };

describe("private swing review", () => {
  it("matches the reference at every mark, varies speed and stops at either end", () => {
    const film = { marks: b, duration: 1500 };
    for (const key of swingPoints)
      expect(referencePosition(a[key], a, film).time).toBe(b[key]);
    expect(referencePosition(800, a, film)).toMatchObject({
      time: 550,
      rate: 1.125,
    });
    expect(referencePosition(1320, a, film)).toMatchObject({
      time: 1150,
      rate: 1.25,
    });
    expect(referencePosition(0, a, film)).toMatchObject({ time: 0, rate: 0 });
    expect(referencePosition(1990, a, film)).toMatchObject({
      time: 1499,
      rate: 0,
    });
    const cut = { marks: { ...b, start: null }, duration: 1500 };
    expect(referencePosition(450, a, cut)).toEqual({
      time: b.top,
      rate: 0,
      waiting: true,
    });
    expect(referencePosition(a.top, a, cut)).toMatchObject({
      time: b.top,
      waiting: false,
    });
  });

  it("allows zero, rejects missing, repeated, reversed or invalid marks", () => {
    expect(orderedMarks([0, 1, 2, 3], 4)).toEqual({
      start: 0,
      top: 1,
      delivery: 2,
      impact: 3,
    });
    for (const times of [
      [1, 2, 3],
      [-1, 2, 3, 4],
      [1, 2, 3, 4, 5],
      [1, 2, 2, 4],
      [1, 3, 2, 4],
      [1, 2.5, 3, 4],
      [1, 2, 3, NaN],
      [1, 2, 3, 5],
    ]) {
      expect(orderedMarks(times, 5)).toBeNull();
    }
    expect(orderedMarks([1, 2, 3, 4], Infinity)).toBeNull();
  });

  it("synchronizes every mark and interpolates each section without extrapolating out of the file", () => {
    for (const key of swingPoints)
      expect(pairedTime(a[key], a, b, 1500)).toBe(b[key]);
    expect(pairedTime(0, a, b, 1500)).toBe(0);
    expect(pairedTime(350, a, b, 1500)).toBe(50);
    expect(pairedTime(800, a, b, 1500)).toBe(550);
    expect(pairedTime(1320, a, b, 1500)).toBe(1150);
    expect(pairedTime(1480, a, b, 1500)).toBe(1345);
    expect(pairedTime(1540, a, b, 1500)).toBe(1410);
    expect(pairedTime(1990, a, b, 1500)).toBe(1499);
  });

  it("measures original elapsed times, reports the signed largest gap and breaks ties by first phase", () => {
    expect(timing(a)).toEqual({ back: 800, down: 320, ratio: 2.5 });
    expect(timingDifference(a, b)).toMatchObject({
      from: "start",
      to: "top",
      delta: -100,
    });
    expect(timingDifference(b, a)).toMatchObject({
      from: "start",
      to: "top",
      delta: 100,
    });
    expect(timingDifference(a, { ...a, delivery: 1390 })).toMatchObject({
      from: "top",
      to: "delivery",
      delta: 50,
    });
    expect(timingDifference(a, a).delta).toBe(0);
  });
});
