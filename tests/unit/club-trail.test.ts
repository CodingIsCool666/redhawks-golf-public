import { describe, expect, it } from "vitest";
import { clubTracker } from "../../src/domain/golf/clubhead";
import {
  recordPoint,
  trailRuns,
  visibleTrail,
  type TrailPoint,
} from "../../src/domain/golf/clubTrail";

const width = 256;
const height = 360;

function scene(x: number, y: number, color: number, shaft = true) {
  const gray = new Uint8Array(width * height).fill(135);
  // A shaft and a heavier tip. The shape and direction change between tests.
  if (shaft)
    for (let i = 0; i < 100; i++) {
      const px = Math.round(128 + ((x - 128) * i) / 100);
      const py = Math.round(166 + ((y - 166) * i) / 100);
      gray[py * width + px] = color;
    }
  for (let dx = -5; dx <= 5; dx++)
    for (let dy = -5; dy <= 5; dy++) {
      if (dx * dx + dy * dy <= 25) gray[(y + dy) * width + x + dx] = color;
    }
  return { width, height, gray };
}

describe("clubhead measurements", () => {
  it.each([
    [38, 166, 20],
    [206, 110, 230],
    [128, 255, 20],
    [140, 68, 230],
  ])("finds the moving end at %i, %i", (x, y, color) => {
    const track = clubTracker(new Uint8Array(width * height).fill(135));
    const point = track(scene(x, y, color), 30);
    expect(point).not.toBeNull();
    expect(Math.abs((point?.x ?? 0) * width - x)).toBeLessThan(3);
    expect(Math.abs((point?.y ?? 0) * height - y)).toBeLessThan(3);
  });
  it("does not trace stationary shapes, lone balls or missing pixels", () => {
    const still = scene(155, 255, 20);
    const track = clubTracker(still.gray);
    expect(track(still, 30)).toBeNull();
    expect(
      clubTracker(new Uint8Array(width * height).fill(135))(
        scene(52, 222, 0, false),
        60,
      ),
    ).toBeNull();
    expect(track({ ...still, gray: still.gray.slice(50) }, 90)).toBeNull();
    expect(track({ ...still, width: 6400 }, 100)).toBeNull();
  });
  it("follows a blurred patch only with supporting travel and a visible core", () => {
    const background = new Uint8Array(width * height).fill(135);
    const track = clubTracker(background);
    for (const [i, x] of [106, 116].entries())
      expect(track(scene(x, 255, 20), i * 33)).not.toBeNull();
    const gray = background.slice();
    for (let y = -3; y <= 3; y++)
      for (let x = -13; x <= 13; x++) gray[(255 + y) * width + 126 + x] = 75;
    const point = track({ width, height, gray }, 66);
    expect(point?.x).toBeCloseTo(126 / width, 2);
    expect(track({ width, height, gray: background }, 99)).toBeNull();
  });
  it("does not keep projecting the path when the head disappears", () => {
    const gray = new Uint8Array(width * height).fill(135);
    const track = clubTracker(gray);
    expect(track(scene(128, 255, 20), 33)).not.toBeNull();
    expect(track(scene(120, 255, 20), 66)).not.toBeNull();
    expect(track({ width, height, gray }, 99)).toBeNull();
  });
});

describe("replaying a trail", () => {
  const point = (ms: number, x: number): TrailPoint => ({ ms, x, y: 0.6 });
  const section = [
    point(33, 0.1),
    point(66, 0.15),
    point(99, 0.2),
    point(132, 0.26),
  ];
  it("merges replay and out-of-order measurements without changing the original", () => {
    const points = recordPoint(section, point(100, 0.23));
    expect(points.map((p) => p.ms)).toEqual([33, 66, 100, 132]);
    expect(section[2]?.x).toBe(0.2);
    expect(recordPoint(points, point(0, 0.05))[0]?.ms).toBe(0);
  });
  it("shows only the path to the current position and hides the tip on a gap", () => {
    const runs = trailRuns(section, 0.75);
    expect(visibleTrail(runs, 0)).toEqual({ path: "", tip: null });
    const frame = visibleTrail(runs, 99);
    expect(frame.tip).toEqual(section[2]);
    expect(frame.path).toContain("L200 600");
    expect(frame.path).not.toContain("260");
    expect(visibleTrail(runs, 500).tip).toBeNull();
  });
  it("drops jitter, standalone points and isolated spikes", () => {
    expect(
      trailRuns([point(10, 0.1), point(43, 0.105), point(75, 0.1)], 1),
    ).toEqual([]);
    expect(
      trailRuns([point(10, 0.1), point(43, 0.1), point(75, 0.22)], 1),
    ).toEqual([]);
    const spike = point(50, 0.6);
    const data = recordPoint(section, spike);
    expect(trailRuns(data, 1)).toEqual([section]);
  });
  it("keeps a fast low sweep across repeated exposures, never a jump without continuation", () => {
    const sweep = [
      point(0, 0.1),
      point(17, 0.1),
      point(33, 0.25),
      point(51, 0.25),
      point(67, 0.41),
    ];
    expect(trailRuns(sweep, 1)).toEqual([sweep]);
    expect(trailRuns(sweep.slice(0, 4), 1)).toEqual([]);
    expect(
      trailRuns(
        sweep.map((p) => ({ ...p, y: 0.3 })),
        1,
      ),
    ).toEqual([]);
  });
  it("breaks the path across a seek or a jump to another object", () => {
    const later = section.map(({ ms, x }) => point(ms + 450, x));
    const jump = section.map(({ ms, x }) => point(ms + 590, x + 0.65));
    const runs = trailRuns([...section, ...later, ...jump], 1);
    expect(runs).toHaveLength(3);
    expect(visibleTrail(runs, 900).path.match(/M/g)).toHaveLength(3);
  });
});
