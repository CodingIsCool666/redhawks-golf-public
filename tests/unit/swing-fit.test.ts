import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FigureSurface } from "../../src/domain/golf/figureSurface";
import { golferMesh, readSuit } from "../../src/domain/golf/golferMesh";
import { jointAngles, kneePlot } from "../../src/domain/golf/jointAngles";
import { findShaft, projectClub } from "../../src/domain/golf/swingClub";
import { fitSwing, midpoint } from "../../src/domain/golf/swingFit";
import { length, sub } from "../../src/domain/golf/swingJoints";
import {
  interpolateClub,
  roundedTrace,
  traceClub,
  type Stroke,
} from "../../src/domain/golf/swingTrace";
import { fixtureGolfer } from "../fixtures/golfer";

const aspect = 0.8;
const shaft = { tip: { x: 0.85, y: 0.875 }, clipped: false };

describe("single-camera golf pose", () => {
  it("plots measured knees separately without joining gaps or future frames", () => {
    const record = kneePlot();
    const { screen } = fixtureGolfer();
    const angles = jointAngles(screen, aspect);
    record(0, 1000, angles);
    expect(record(34, 1000, angles).left).toContain("L");
    screen.rightKnee.visibility = 0;
    record(66, 1000, jointAngles(screen, aspect));
    const visible = record(100, 1000, angles);
    expect(visible.left.match(/M/g)).toHaveLength(1);
    expect(visible.right.match(/M/g)).toHaveLength(2);
    expect(record(300, 1000, angles).left.match(/M/g)).toHaveLength(2);
    expect(record(0, 1000, angles).right).not.toContain("L");
  });
  it("keeps the grip together despite conflicting depths and follows visible hand travel", () => {
    const sample = fixtureGolfer();
    sample.world.leftHand.z += 0.4;
    sample.world.rightHand.z -= 0.4;
    const start = fitSwing(sample, aspect);
    expect(start.gripping).toBe(true);
    expect(
      length(sub(start.world.leftHand, start.world.rightHand)),
    ).toBeLessThan(0.06);
    const recorded = structuredClone(sample);
    for (const key of [
      "leftHand",
      "rightHand",
      "leftWrist",
      "rightWrist",
    ] as const) {
      sample.screen[key].x -= 0.14;
      sample.screen[key].y -= 0.18;
    }
    const next = fitSwing(sample, aspect, start, 33);
    const travel = sub(
      midpoint(next.world, "Hand"),
      midpoint(start.world, "Hand"),
    );
    expect(travel.x).toBeCloseTo(-0.14 * aspect * start.scale, 2);
    expect(travel.y).toBeCloseTo(0.18 * start.scale, 2);
    expect(sample.world).toEqual(recorded.world);
    expect(fitSwing(sample, aspect, start, 300)).toEqual(
      fitSwing(sample, aspect),
    );
  });
  it("honors separate hands and declines to attach a club without a shared grip", () => {
    const sample = fixtureGolfer();
    sample.screen.rightHand.x = 0.2;
    const fit = fitSwing(sample, aspect);
    expect(fit.gripping).toBe(false);
    expect(fit.world.rightHand.x).toBeLessThan(-0.3);
    expect(projectClub(sample, fit, aspect, shaft)).toBeNull();
    sample.screen.leftHand.visibility = sample.screen.rightHand.visibility = 0;
    expect(fitSwing(sample, aspect).gripping).toBe(false);
  });
  it("relies on the visible hand only while an established grip is occluded", () => {
    const sample = fixtureGolfer();
    const prev = fitSwing(sample, aspect);
    sample.screen.rightHand.x -= 0.16;
    expect(fitSwing(sample, aspect, prev, 33).gripping).toBe(false);
    sample.screen.rightHand.visibility = 0.12;
    const tracked = fitSwing(sample, aspect, prev, 33);
    expect(tracked.gripping).toBe(true);
    const fading = fitSwing(sample, aspect, tracked, 100);
    expect(fading.gripping).toBe(true);
    expect(fitSwing(sample, aspect, fading, 33).gripping).toBe(false);
    expect(Math.abs(midpoint(tracked.world, "Hand").x)).toBeLessThan(0.035);
    expect(fitSwing(sample, aspect, prev, 250).gripping).toBe(false);
    sample.screen.leftHand.visibility = 0.15;
    expect(fitSwing(sample, aspect, prev, 33).gripping).toBe(false);
  });
  it("clears the torso in depth for a visible crossing arm", () => {
    const sample = fixtureGolfer();
    sample.screen.leftElbow.x = 0.5;
    sample.world.leftElbow.z = 0;
    const fit = fitSwing(sample, aspect);
    expect(fit.world.leftElbow.z).toBeGreaterThan(0.16);
    expect(Math.abs(fit.world.leftElbow.x)).toBeLessThan(0.09);
  });
  it("measures knee and torso angles in pixels and hides weak or overlapping estimates", () => {
    const { screen: p } = fixtureGolfer();
    Object.assign(p.leftHip, { x: 0.5, y: 0.45 });
    Object.assign(p.leftKnee, { x: 0.7, y: 0.55 });
    Object.assign(p.leftAnkle, { x: 0.5, y: 0.65 });
    p.rightHip.x = 0.3;
    p.rightHip.y = 0.45;
    Object.assign(p.leftShoulder, { x: 0.8, y: 0.25 });
    Object.assign(p.rightShoulder, { x: 0.4, y: 0.25 });
    const angles = jointAngles(p, 0.5);
    expect(angles.knees[0]?.angle).toBe(90);
    expect(angles.tilt).toBe(27);
    p.rightKnee = { ...p.leftKnee, visibility: 0.72 };
    expect(jointAngles(p, 0.5).knees.map((k) => k.side)).toEqual(["left"]);
    p.leftHip.visibility = 0.2;
    const hidden = jointAngles(p, 0.5);
    expect(hidden.tilt).toBeNull();
    expect(hidden.knees.map((k) => k.side)).toEqual(["right"]);
  });
});

describe("image-supported club", () => {
  it("follows a shaft crossing the far edge of the glove without pulling its tip toward the wrist", () => {
    const sample = fixtureGolfer();
    const width = 320,
      height = 400;
    const data = new Uint8ClampedArray(width * height * 4).fill(190);
    for (let i = 0; i < 132; i++) {
      const x = Math.round(167 + (112 * i) / 132);
      const index = 4 * ((211 + i) * width + x);
      data.fill(15, index - 4, index + 8);
    }
    const observed = findShaft({ data, width, height }, sample);
    expect(observed).not.toBeNull();
    expect(Math.abs(observed!.tip.x * width - 279)).toBeLessThan(6);
    expect(Math.abs(observed!.tip.y * height - 343)).toBeLessThan(6);
    const fit = fitSwing(sample, aspect);
    const first = projectClub(sample, fit, aspect, observed)!;
    fit.world.leftHand.x += 0.06;
    const corrected = projectClub(sample, fit, aspect, observed)!;
    expect(corrected.grip.x).toBeGreaterThan(first.grip.x);
    expect(corrected.tip).toEqual(first.tip);
  });
  it("finds a thin shaft beside the grip but leaves blank frames empty", () => {
    const sample = fixtureGolfer();
    const width = 320,
      height = 400;
    const data = new Uint8ClampedArray(width * height * 4).fill(200);
    const image = { data, width, height };
    expect(findShaft(image, sample)).toBeNull();
    for (let i = 0; i <= 132; i++) {
      const x = Math.round(160 + (112 * i) / 132);
      const index = 4 * ((218 + i) * width + x);
      data.fill(10, index - 4, index + 8);
    }
    const found = findShaft(image, sample);
    expect(found?.clipped).toBe(false);
    expect(Math.abs(found!.tip.x * width - 272)).toBeLessThan(6);
    expect(Math.abs(found!.tip.y * height - 350)).toBeLessThan(6);
    sample.screen.leftHand.visibility =
      sample.screen.rightHand.visibility = 0.1;
    expect(findShaft(image, sample)).toBeNull();
  });
  it("draws only contiguous tips, respects the mesh budget and breaks at an edge or jump", () => {
    const sample = fixtureGolfer();
    const fit = fitSwing(sample, aspect);
    let stroke: Stroke = traceClub(sample, fit, aspect, shaft, 0, []);
    for (let i = 1; i <= 30; i++)
      stroke = traceClub(
        sample,
        fit,
        aspect,
        { tip: { x: 0.85 - 0.002 * i, y: 0.875 }, clipped: false },
        16 * i,
        stroke.tips,
      );
    expect(stroke.tips).toHaveLength(22);
    const curve = roundedTrace(stroke.drawing.trail);
    expect(curve.length).toBeLessThanOrEqual(61);
    expect(curve[0]).toEqual(stroke.drawing.trail[0]);
    expect(curve.at(-1)).toEqual(stroke.drawing.trail.at(-1));
    expect(stroke.drawing.club?.grip).toEqual(midpoint(fit.world, "Hand"));
    const suit = readSuit(readFileSync("src/assets/swing/suit.obj", "utf8"));
    const geometry = golferMesh(
      fit.world,
      new FigureSurface(),
      suit,
      stroke.drawing,
    );
    expect(geometry.indices.length).toBeGreaterThan(geometry.clubStart);
    expect(geometry.vertices.every(Number.isFinite)).toBe(true);
    expect(
      geometry.indices.every((i) => i * 9 < geometry.vertices.length),
    ).toBe(true);
    for (const ms of [461, 600])
      expect(
        traceClub(sample, fit, aspect, shaft, ms, stroke.tips).tips,
      ).toHaveLength(1);
    const jump = { tip: { x: 0.12, y: 0.48 }, clipped: false };
    expect(
      traceClub(sample, fit, aspect, jump, 496, stroke.tips).tips,
    ).toHaveLength(1);
    for (const measurement of [null, { ...shaft, clipped: true }])
      expect(
        traceClub(sample, fit, aspect, measurement, 496, stroke.tips).tips,
      ).toEqual([]);
  });
  it("moves the club with the hand across the angle wrap and never fills a gap", () => {
    const grip = { x: 0, y: 0, z: 0.2 };
    const make = (y: number) => {
      const tip = { x: -0.8, y, z: 0.2 };
      return { club: { grip, tip, clipped: false }, trail: [grip, tip] };
    };
    const a = make(0.2),
      b = make(-0.2),
      hand = { ...grip, x: 0.1 };
    const half = interpolateClub(a, b, hand, 0.5)!;
    expect(half.club!.grip).toEqual(hand);
    expect(half.club!.tip.y).toBeCloseTo(0);
    expect(half.club!.tip.x).toBeCloseTo(0.1 - Math.hypot(0.8, 0.2));
    expect(half.trail.at(-1)).toEqual(half.club!.tip);
    expect(interpolateClub(a, { ...b, trail: [] }, hand, 0.5)).toBeNull();
    expect(interpolateClub(null, b, hand, 0.5)).toBeNull();
    expect(interpolateClub(a, b, hand, 1)).toBe(b);
  });
});
