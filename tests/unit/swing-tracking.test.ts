import { describe, expect, it, vi } from "vitest";
import { fixtureGolfer } from "../fixtures/golfer";
import { fitSwing, soleOffset } from "../../src/domain/golf/swingFit";
import { sub, unit, type Pose } from "../../src/domain/golf/swingJoints";
import {
  abruptTurn,
  orientation,
  recoverStill,
  trackFigure,
  unmirror,
  usableFigure,
} from "../../src/domain/golf/swingTracking";

const aspect = 0.8;

function bottom(p: Pose, side: "left" | "right") {
  const direction = unit(sub(p[`${side}Toe`], p[`${side}Heel`]));
  return p[`${side}Ankle`].y + soleOffset(direction);
}

describe("3D swing reconstruction", () => {
  it("rejects split hands, impossible reach, folded legs and inverted shoulders", () => {
    const sample = fixtureGolfer();
    const fit = fitSwing(sample, aspect);
    expect(usableFigure(fit)).toBe(true);
    for (const key of ["rightHand", "rightWrist"] as const)
      Object.assign(sample.screen[key], { x: 0.19, y: 0.06 });
    expect(usableFigure(fitSwing(sample, aspect))).toBe(false);
    for (const key of [
      "rightWrist",
      "leftElbow",
      "rightKnee",
      "leftAnkle",
    ] as const) {
      const bad = structuredClone(fit);
      bad.world[key].y = 1.1;
      expect(usableFigure(bad)).toBe(false);
    }
    const p = fit.world;
    [p.leftShoulder, p.rightShoulder] = [p.rightShoulder, p.leftShoulder];
    expect(usableFigure(fit)).toBe(false);
  });
  it("bridges a brief miss only while playing, with a deadline based on the last good detection", () => {
    const sample = fixtureGolfer();
    const fit = fitSwing(sample, aspect);
    const current = trackFigure(null, fit, 100, 0.25);
    expect(current?.world).toBe(fit.world);
    const split = { ...fit, gripping: false };
    const missed = trackFigure(current, split, 133, 0.25);
    expect(missed).toBe(current);
    expect(trackFigure(missed, split, 166, 0.25)).toBeNull();
    expect(trackFigure(current, null, 101, 0)).toBeNull();
    expect(trackFigure(current, null, 90, 1)).toBeNull();
    expect(trackFigure(current, null, 500, 1)).toBeNull();
    expect(trackFigure(null, split, 500, 1)).toBeNull();
    expect(trackFigure(missed, fit, 166, 0.25)?.time).toBe(166);
  });
  it("rejects a reversed stance and avoids interpolating through a one-frame side swap", () => {
    const fit = fitSwing(fixtureGolfer(), aspect);
    const p = fit.world;
    const first = trackFigure(null, fit, 0, 1);
    [p.leftEar, p.rightEar] = [p.rightEar, p.leftEar];
    const swapped = { ...fit, world: structuredClone(p) };
    [p.leftEar, p.rightEar] = [p.rightEar, p.leftEar];
    expect(trackFigure(first, swapped, 33, 1)).toBe(first);
    expect(trackFigure(first, swapped, 1000, 1)?.smooth).toBe(false);
    for (const s of ["left", "right"] as const) {
      p[`${s}Toe`].z = p[`${s}Heel`].z - 0.21;
      p[`${s}Knee`].z = p[`${s}Ankle`].z - 0.06;
      if (s === "left") expect(usableFigure(fit)).toBe(true);
    }
    expect(usableFigure(fit)).toBe(false);
  });
  it("damps a single wrist roll and foot swivel without losing the grip center or a sustained pivot", () => {
    const sample = fixtureGolfer();
    const first = fitSwing(sample, aspect);
    const target = structuredClone(sample);
    target.world.leftWrist.z += 0.2;
    target.world.rightWrist.z -= 0.2;
    target.screen.leftHeel.y -= 0.07;
    target.screen.leftToe.x += 0.1;
    const raw = fitSwing(target, aspect);
    const smooth = fitSwing(target, aspect, first, 32);
    expect(
      Math.abs(smooth.world.leftWrist.z - first.world.leftWrist.z),
    ).toBeLessThan(Math.abs(raw.world.leftWrist.z - first.world.leftWrist.z));
    const lift = (p: Pose) => p.leftAnkle.y - p.rightAnkle.y;
    expect(lift(smooth.world)).toBeLessThan(lift(raw.world));
    let next = smooth;
    for (let i = 0; i < 10; i++) next = fitSwing(target, aspect, next, 32);
    expect(lift(next.world)).toBeGreaterThan(0.04);
    expect(next.gripping).toBe(true);
    expect(fitSwing(target, aspect, next, 180)).toEqual(raw);
  });
  it("levels the shoes for an elevated camera and retains the heel lift of a pivot", () => {
    const sample = fixtureGolfer();
    for (const key of ["rightAnkle", "rightHeel", "rightToe"] as const)
      sample.screen[key].y -= 0.07;
    const before = structuredClone(sample);
    const level = fitSwing(sample, aspect).world;
    expect(sample).toEqual(before);
    expect(bottom(level, "left")).toBeCloseTo(bottom(level, "right"), 5);
    sample.screen.rightHeel.y -= 0.081;
    const pivot = fitSwing(sample, aspect).world;
    expect(pivot.rightAnkle.y - pivot.leftAnkle.y).toBeGreaterThan(0.05);
    expect(bottom(pivot, "right")).toBeCloseTo(bottom(pivot, "left"), 5);
    expect(pivot.rightToe.y).toBeLessThan(pivot.rightHeel.y);
  });
});

describe("same-frame second pass", () => {
  it("uses a nearby direction to reject a side swap while keeping the new frame's motion", () => {
    const good = fixtureGolfer();
    const direction = { axis: orientation(good.world), elapsedMs: 42 };
    const backwards = structuredClone(good);
    for (const part of [
      "Hip",
      "Shoulder",
      "Ear",
      "Elbow",
      "Knee",
      "Ankle",
      "Toe",
      "Heel",
      "Wrist",
      "Hand",
    ] as const) {
      for (const p of [backwards.screen, backwards.world]) {
        const left = `left${part}` as const,
          right = `right${part}` as const;
        [p[left], p[right]] = [p[right], p[left]];
      }
    }
    expect(abruptTurn(backwards.world, direction)).toBe(true);
    expect(abruptTurn(backwards.world, { ...direction, elapsedMs: 500 })).toBe(
      false,
    );
    good.screen.leftElbow.y += 0.025;
    const result = recoverStill(
      backwards,
      aspect,
      () => unmirror(good),
      direction,
    );
    expect(result.screen.leftElbow.y).toBe(good.screen.leftElbow.y);
    expect(abruptTurn(result.world, direction)).toBe(false);
  });
  it("leaves reliable grips and two clearly separated hands alone", () => {
    const first = fixtureGolfer();
    const retry = vi.fn(() => null);
    expect(recoverStill(first, aspect, retry)).toBe(first);
    first.screen.rightHand.x = first.screen.rightWrist.x = 0.1;
    expect(recoverStill(first, aspect, retry)).toBe(first);
    expect(retry).not.toHaveBeenCalled();
  });
  it("restores handedness and uses a second estimate only with a consistent torso and visible anchor", () => {
    const good = fixtureGolfer();
    const mirrored = unmirror(good);
    expect(mirrored.world.rightElbow.x).toBe(-good.world.leftElbow.x);
    expect(mirrored.world.rightElbow.z).toBe(good.world.leftElbow.z);
    expect(mirrored.screen.leftWrist.x).toBeCloseTo(
      1 - good.screen.rightWrist.x,
    );
    const hidden = fixtureGolfer();
    hidden.screen.rightHand.visibility = 0.13;
    hidden.screen.rightHand.x = 0.1;
    const recovered = recoverStill(hidden, aspect, () => mirrored);
    expect(recovered.world).toEqual(good.world);
    expect(recovered.screen.leftWrist.x).toBeCloseTo(good.screen.leftWrist.x);
    expect(recoverStill(hidden, aspect, () => null)).toBe(hidden);
    expect(recoverStill(hidden, aspect, () => unmirror(hidden))).toBe(hidden);
    const other = structuredClone(mirrored);
    other.screen.leftHip.x -= 0.45;
    expect(recoverStill(hidden, aspect, () => other)).toBe(hidden);
    hidden.screen.leftHand.x = 0.81;
    expect(recoverStill(hidden, aspect, () => mirrored)).toBe(hidden);
  });
});
