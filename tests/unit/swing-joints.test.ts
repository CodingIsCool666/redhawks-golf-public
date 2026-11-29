import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  readPose,
  blendPose,
  trackFrame,
  interpolatePose,
  length,
  sub,
  jointNames,
} from "../../src/domain/golf/swingJoints";
import { golferMesh, readSuit } from "../../src/domain/golf/golferMesh";
import { FigureSurface } from "../../src/domain/golf/figureSurface";
import { fixtureGolfer, fixtureLandmarks } from "../fixtures/golfer";

describe("private swing posture", () => {
  it("keeps image coordinates for overlays and converts the 3D axes", () => {
    const p = fixtureGolfer();
    expect(p.screen.leftAnkle.y).toBeGreaterThan(p.screen.leftKnee.y);
    expect(p.world.leftAnkle.y).toBeLessThan(p.world.leftKnee.y);
    expect(p.world.nose.z).toBeGreaterThan(p.world.leftEar.z);
    expect(p.uncertain).toBe(false);
  });
  it("rejects partial detections and flags obscured joints", () => {
    const { image, world } = fixtureLandmarks();
    expect(readPose()).toBeNull();
    expect(readPose(image, world.slice(0, 27))).toBeNull();
    image[15]!.visibility = 0.2;
    expect(readPose(image, world)?.uncertain).toBe(true);
    world[8]!.z = Infinity;
    expect(readPose(image, world)).toBeNull();
    const hidden = fixtureLandmarks();
    hidden.image[27]!.visibility = 0.1;
    hidden.image[28]!.visibility = 0.1;
    expect(readPose(hidden.image, hidden.world)).toBeNull();
  });
  it("smooths adjacent frames but never across seeks", () => {
    const a = fixtureGolfer(),
      b = fixtureGolfer();
    b.world.leftHip.x += 0.05;
    const hip = blendPose(a, b, 22).world.leftHip.x;
    expect(hip).toBeGreaterThan(a.world.leftHip.x);
    expect(hip).toBeLessThan(b.world.leftHip.x);
    for (const delta of [-10, 0, 135]) expect(blendPose(a, b, delta)).toBe(b);
  });
  it("dampens stationary depth jitter while following visible hand speed", () => {
    const start = fixtureGolfer();
    let previous = start;
    for (let n = 0; n < 48; n++) {
      const pose = fixtureGolfer();
      pose.world.leftWrist.z += (n % 2 ? 1 : -1) * 0.014;
      previous = blendPose(previous, pose, 33);
      expect(
        Math.abs(previous.world.leftWrist.z - start.world.leftWrist.z),
      ).toBeLessThan(0.006);
    }
    const down = fixtureGolfer();
    for (const name of jointNames) {
      down.world[name].x += 0.113;
      down.screen[name].x += 0.073;
    }
    const fast = blendPose(start, down, 33);
    expect(fast.world.leftWrist.x - start.world.leftWrist.x).toBeGreaterThan(
      0.09,
    );
  });
  it("keeps hidden joints attached and resists a left/right swap", () => {
    const start = fixtureGolfer(),
      now = fixtureGolfer();
    now.world.leftWrist.z += 0.56;
    now.world.leftWrist.visibility = 0.1;
    [now.world.leftShoulder, now.world.rightShoulder] = [
      now.world.rightShoulder,
      now.world.leftShoulder,
    ];
    const { world, uncertain } = blendPose(start, now, 33);
    expect(uncertain).toBe(true);
    expect(world.leftShoulder.x).toBeGreaterThan(world.rightShoulder.x);
    expect(length(sub(world.leftWrist, world.leftElbow))).toBeCloseTo(
      length(sub(start.world.leftWrist, start.world.leftElbow)),
      5,
    );
    expect(world.leftWrist.visibility).toBe(0.1);
  });
  it("interpolates in playback only and never repeats a missed frame indefinitely", () => {
    const a = fixtureGolfer(),
      b = fixtureGolfer();
    b.world.leftElbow.z += 0.08;
    const initial = trackFrame(null, a, 100, 1)!;
    const held = trackFrame(initial, null, 133, 0.25)!;
    expect(held.held).toBe(true);
    expect(trackFrame(held, null, 166, 0.25)).toBeNull();
    expect(trackFrame(initial, null, 120, 0)).toBeNull();
    const playing = trackFrame(initial, b, 133, 0.25)!;
    expect(playing.transition).toBeGreaterThan(33);
    const halfway = interpolatePose(a.world, b.world, 0.5);
    expect(halfway.leftElbow.z).toBeCloseTo(a.world.leftElbow.z + 0.04);
    expect(interpolatePose(a.world, b.world, 1)).toBe(b.world);
    for (const [t, rate] of [
      [133, 0],
      [88, 1],
      [270, 1],
    ] as const) {
      const exact = trackFrame(initial, b, t, rate)!;
      expect(exact.transition).toBe(0);
      expect(exact.pose).toBe(b);
    }
  });
  const suit = readSuit(readFileSync("src/assets/swing/suit.obj", "utf8"));
  it("mirrors the garment without splitting its center seam or reversing its normals", () => {
    const part = readSuit("v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf 1 2 3 4\n");
    expect(part.vertices.length / 6).toBe(6);
    expect([...part.indices]).toEqual([0, 1, 3, 5, 5, 4, 2, 0]);
    expect(part.vertices[12]).toBe(-1);
    expect(suit.vertices.length / 6).toBe(10649);
    expect(suit.indices.length / 4).toBe(10600);
  });
  it("produces a bounded 3D mesh with an independent shoulder and hip overlay", () => {
    const a = fixtureGolfer();
    const geometry = golferMesh(a.world, new FigureSurface(), suit);
    expect(geometry.bodyCount).toBeGreaterThan(1000);
    expect(geometry.indices.length).toBeGreaterThan(geometry.bodyCount);
    expect(geometry.indices.length % 3).toBe(0);
    expect(
      geometry.indices.every((i) => i * 9 < geometry.vertices.length),
    ).toBe(true);
    expect(geometry.vertices.every(Number.isFinite)).toBe(true);
    a.world.rightWrist.x -= 0.1;
    const moved = golferMesh(a.world, new FigureSurface(), suit);
    expect(moved.vertices.some((v, i) => v !== geometry.vertices[i])).toBe(
      true,
    );
  });
  it("uses stable mesh topology during a turn and tolerates overlapping joint estimates", () => {
    const pose = fixtureGolfer().world,
      surface = new FigureSurface();
    const first = golferMesh(pose, surface, suit);
    const indices = first.indices.slice();
    Object.assign(pose.leftShoulder, { x: 0.05, y: 0.37, z: 0.422 });
    Object.assign(pose.rightShoulder, { x: -0.086, y: 0.492, z: 0.047 });
    Object.assign(pose.leftElbow, { x: -0.096, y: 0.485, z: 0.476 });
    Object.assign(pose.leftWrist, { x: -0.38, y: 0.575, z: 0.3 });
    Object.assign(pose.leftHand, { x: -0.455, y: 0.616, z: 0.282 });
    const next = golferMesh(pose, surface, suit);
    expect(next.vertices.buffer).toBe(first.vertices.buffer);
    expect(next.indices.every((n, i) => n === indices[i])).toBe(true);
    expect(next.vertices.every(Number.isFinite)).toBe(true);
    pose.leftWrist = pose.leftElbow;
    pose.leftEar = pose.rightEar;
    pose.leftToe = pose.leftHeel;
    const occluded = golferMesh(pose, surface, suit);
    expect(occluded.vertices.every(Number.isFinite)).toBe(true);
  });
});
