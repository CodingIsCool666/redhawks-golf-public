import { describe, expect, it } from "vitest";
import { findBodyGuides } from "../../src/domain/golf/bodyGuides";
import { fixtureGolfer } from "../fixtures/golfer";
import { frameSize } from "../../src/features/swing/guideFrame";
import { findSetupLines } from "../../src/domain/golf/setupLines";
import { emptyGuides, placeGuide } from "../../src/domain/golf/swingGuides";

// Synthetic pixels only. The ball is white and the shaft is darker than the turf.
function setup() {
  const width = 240;
  const height = 320;
  const data = new Uint8ClampedArray(width * height * 4);
  function pixel(x: number, y: number, value: number) {
    data.set([value, value, value, 255], 4 * (y * width + x));
  }
  for (let i = 0; i < data.length; i += 4) data.set([64, 135, 70, 255], i);
  function ball(x: number) {
    for (let i = -3; i <= 3; i++)
      for (let j = -3; j <= 3; j++)
        if (i * i + j * j <= 9) pixel(x + i, 235 + j, 246);
  }
  function shaft(x: number, slope: number, length = 80, below = 0) {
    for (let d = -below; d <= length; d++)
      pixel(Math.round(x + (slope > 0 ? 7 : -7) + d * slope), 235 - d, 10);
  }
  return { frame: { width, height, data }, ball, shaft };
}

describe("finding setup guides", () => {
  it.each([0.1, -0.1, 0.8, -0.8])(
    "fits a shaft of slope %s only for a matching view",
    (slope) => {
      const { frame, ball, shaft } = setup();
      const faceOn = Math.abs(slope) < 0.2;
      ball(120);
      shaft(120, slope);
      const result = findSetupLines(frame, faceOn);
      expect(result?.ballX).toBe(0.5);
      const club = slope > 0 ? 127 : 113;
      expect(result?.shaft.club.x).toBeCloseTo(club / 240, 2);
      expect(result?.shaft.grip.y).toBeCloseTo(155 / 320, 2);
      expect(result?.shaft.grip.x).toBeCloseTo((club + 80 * slope) / 240, 2);
      expect(findSetupLines(frame, !faceOn)).toBeNull();
    },
  );
  it("requires a ball and a long contrasting stripe that ends near it", () => {
    const { frame, ball, shaft } = setup();
    expect(findSetupLines(frame, true)).toBeNull();
    ball(120);
    expect(findSetupLines(frame, true)).toBeNull();
    shaft(120, 0, 30);
    expect(findSetupLines(frame, true)).toBeNull();
    shaft(120, 0, 90, 25);
    expect(findSetupLines(frame, true)).toBeNull();
    const noBall = setup();
    noBall.shaft(120, 0.2);
    expect(findSetupLines(noBall.frame, true)).toBeNull();
  });
  it("declines two equally plausible balls or a cluster", () => {
    const { frame, ball, shaft } = setup();
    for (const x of [80, 160]) {
      ball(x);
      shaft(x, 0);
    }
    expect(findSetupLines(frame, true)).toBeNull();
    const busy = setup();
    for (const x of [105, 115, 125, 135]) busy.ball(x);
    busy.shaft(115, 0);
    expect(findSetupLines(busy.frame, true)).toBeNull();
  });
  it("ignores undersized, oversized or incomplete pixel buffers", () => {
    const { frame } = setup();
    expect(findSetupLines({ ...frame, height: 160 }, true)).toBeNull();
    expect(findSetupLines({ ...frame, width: 801 }, true)).toBeNull();
    expect(
      findSetupLines({ ...frame, data: frame.data.slice(1) }, true),
    ).toBeNull();
  });
});

describe("finding fixed body references at setup", () => {
  it("aligns narrow and wide uploads before reading a single-channel mask", () => {
    for (const [width, height] of [
      [720, 1280],
      [404, 720],
      [1920, 1080],
      [233, 405],
    ] as const) {
      const frame = frameSize(width, height, 780, 440);
      expect(frame.width % 4).toBe(0);
      expect(frame.height % 4).toBe(0);
      expect(frame.width).toBeLessThanOrEqual(780);
      expect(frame.height).toBeLessThanOrEqual(440);
      expect(frame.width / frame.height).toBeCloseTo(width / height, 1);
    }
  });
  const width = 300,
    height = 400;
  function outline() {
    const data = new Float32Array(width * height);
    for (let y = 140; y < 230; y++)
      data.fill(1, y * width + 125, y * width + 176);
    return { width, height, data };
  }
  function side(direction: number) {
    const p = fixtureGolfer().screen;
    p.leftShoulder.x = p.rightShoulder.x = 0.5 + 0.15 * direction;
    p.nose.x = 0.5 + 0.22 * direction;
    p.leftEar.x = p.rightEar.x = 0.5 + 0.18 * direction;
    return p;
  }
  it.each([1, -1])(
    "finds the back edge on either side of the image (%i)",
    (direction) => {
      const g = findBodyGuides(side(direction), width / height, outline());
      expect(g?.head?.radius).toBeCloseTo(0.067, 2);
      expect(g?.hip).toBeCloseTo((150 - direction * 26) / 300, 4);
    },
  );
  it("uses only the head when the view is face-on or the silhouette is unusable", () => {
    const g = findBodyGuides(fixtureGolfer().screen, width / height, outline());
    expect(g?.head?.x).toBeCloseTo(0.5);
    expect(g?.hip).toBeNull();
    const mask = outline();
    mask.data.fill(1);
    expect(findBodyGuides(side(1), width / height, mask)?.hip).toBeNull();
    mask.data.fill(0);
    expect(findBodyGuides(side(1), width / height, mask)?.hip).toBeNull();
  });
  it("leaves cropped or unclear references to the golfer", () => {
    const p = side(-1);
    p.leftEar.visibility = p.rightEar.visibility = 0.1;
    expect(findBodyGuides(p, 0.75)).toBeNull();
    p.leftEar.visibility = 1;
    p.leftEar.y = p.rightEar.y = 0.02;
    expect(findBodyGuides(p, 0.75)).toBeNull();
    expect(findBodyGuides(side(1), NaN, outline())).toBeNull();
  });
});

describe("placing guides in the original video", () => {
  const club = { x: 0.8, y: 0.8 };
  const grip = { x: 0.4, y: 0.6 };
  it("draws between two points and adjusts the closer end without changing the original", () => {
    const first = placeGuide(emptyGuides, "shaft", grip, 0.5, club);
    const end = { x: 0.75, y: 0.75 };
    expect(placeGuide(first, "shaft", end, 0.5, null).shaft).toEqual({
      club: end,
      grip,
    });
    expect(first.shaft).toEqual({ club, grip });
    expect(placeGuide(emptyGuides, "shaft", club, 0.5, club)).toBe(emptyGuides);
  });
  it("sizes a circle in units of video height and keeps its radius on a tap", () => {
    const first = placeGuide(emptyGuides, "head", { x: 0.45, y: 0.6 }, 2, grip);
    expect(first.head?.radius).toBeCloseTo(0.1);
    expect(placeGuide(first, "head", club, 2, null).head).toEqual({
      ...club,
      radius: first.head?.radius,
    });
    expect(placeGuide(first, "head", club, 2, grip).head?.radius).toBe(0.15);
  });
  it("keeps a vertical guide at the very edge distinct from no guide", () => {
    expect(
      placeGuide(emptyGuides, "vertical", { x: 0, y: 0.3 }, 1, null).vertical,
    ).toBe(0);
    expect(emptyGuides.vertical).toBeNull();
  });
});
