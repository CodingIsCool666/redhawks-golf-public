import { expect, it } from "vitest";
import {
  deliveryFrames,
  foreshortenedDelivery,
  parallelShaft,
} from "../../src/domain/golf/delivery";
import { clubTracker } from "../../src/domain/golf/clubhead";

function reading(to: number, slope: number, tip = true, height = 0.5) {
  return { to, shaft: { slope, tip, length: 0.25, height } };
}
it("uses the closest observed shaft to horizontal on the way down, regardless of handedness", () => {
  for (const sign of [-1, 1]) {
    const clip = [
      reading(300, 0),
      reading(1100, 0),
      reading(1280, 0.31 * sign),
      reading(1320, -0.02 * sign),
      reading(1360, -0.34 * sign),
      reading(1500, 0),
    ];
    expect(parallelShaft(clip, 1000, 1500)).toBe(1321);
  }
});
it("rejects a static stripe, top, high background and an unobservable crossing", () => {
  expect(
    parallelShaft(
      [
        reading(1120, 0),
        reading(1375, 0, false),
        reading(1380, 0, false),
        reading(1400, 0, true, 0.25),
      ],
      1000,
      1500,
    ),
  ).toBeNull();
  expect(
    parallelShaft([reading(1370, 0.6), reading(1400, -0.52)], 1000, 1500),
  ).toBeNull();
});
it("extracts the shaft direction from pixels even without a visible clubhead", () => {
  const width = 240,
    height = 300,
    gray = new Uint8Array(width * height).fill(110);
  const track = clubTracker(gray.slice());
  const samples: Parameters<typeof parallelShaft>[0][number][] = [];
  for (let x = 40; x <= 132; x++) gray[150 * width + x] = 255;
  track({ width, height, gray }, 1340, (shaft) =>
    samples.push({ to: 1340, shaft }),
  );
  expect(samples[0]?.shaft?.slope).toBeCloseTo(0);
});

it("prefers a turning shaft over an earlier short horizontal feature in the shirt", () => {
  const short = {
    to: 1310,
    shaft: { height: 0.36, length: 0.103, slope: 0, tip: false },
  };
  const samples = [
    reading(1280, 0.4, false, 0.33),
    short,
    reading(1350, 0.54, false, 0.38),
    reading(1390, 0.06, false, 0.43),
    reading(1440, -0.5, false, 0.5),
  ];
  expect(parallelShaft(samples, 1000, 1500)).toBe(1391);
  expect(parallelShaft(samples.slice(0, 3), 1000, 1500)).toBeNull();
});
it("uses a foreshortened down-the-line club only as an estimate", () => {
  const samples = [
    reading(1340, 1.4, true, 0.32),
    { to: 1400, shaft: { height: 0.45, length: 0.1, slope: 1, tip: false } },
    reading(1470, 1.7, true, 0.54),
  ];
  expect(parallelShaft(samples, 1000, 1500)).toBeNull();
  expect(foreshortenedDelivery(samples, 1000, 1500)).toBe(1401);
  expect(foreshortenedDelivery(samples.slice(0, 2), 1000, 1500)).toBeNull();
});
it("resamples only bounded original frames from the downswing", () => {
  const clock = Array.from({ length: 2000 }, (_, i) => i * 4);
  const times = deliveryFrames(clock, 2440, 3900);
  expect(times).toHaveLength(20);
  expect(times.every((t) => clock.includes(t) && t > 2440 && t < 3900)).toBe(
    true,
  );
  expect(new Set(times).size).toBe(20);
});
