import { readPose, type Landmark } from "../../src/domain/golf/swingJoints";

// Fictional figure at address. Coordinates follow the model's hip-centered
// convention. No video frames or player measurements go into the fixture.
export function fixtureLandmarks() {
  const world: Landmark[] = Array.from({ length: 33 }, () => ({
    x: 0,
    y: -0.65,
    z: -0.35,
    visibility: 1,
  }));
  function pair(
    i: number,
    x: number,
    y: number,
    z: number,
    tilt = 0,
    twist = 0,
  ) {
    world[i] = { x, y, z: z + twist, visibility: 1 };
    world[i + 1] = { x: -x, y: y + tilt, z: z - twist, visibility: 1 };
  }
  world[0] = { x: 0, y: -0.534, z: -0.445, visibility: 1 };
  pair(7, 0.079, -0.61, -0.345);
  pair(11, 0.203, -0.446, -0.243, 0.024, 0.03);
  pair(13, 0.203, -0.174, -0.28, 0.02, 0.01);
  pair(15, 0.039, 0.079, -0.344, 0.02, 0.01);
  pair(19, 0.011, 0.146, -0.399, 0.03);
  pair(23, 0.116, 0, 0, 0.01, 0.008);
  pair(25, 0.175, 0.399, -0.197, 0.011);
  pair(27, 0.202, 0.814, -0.102);
  pair(29, 0.212, 0.865, -0.082);
  pair(31, 0.26, 0.876, -0.292);
  const image = world.map(({ x, y, z, visibility }) => ({
    x: 0.5 + x * 0.65,
    y: 0.46 + y * 0.52,
    z,
    visibility,
  }));
  return { world, image };
}

export function fixtureGolfer() {
  const { image, world } = fixtureLandmarks();
  const pose = readPose(image, world);
  if (!pose) throw new Error("Fictional golfer invalid");
  return pose;
}
