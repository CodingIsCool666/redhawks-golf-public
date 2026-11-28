import { describe, expect, it } from "vitest";
import {
  adjacentFrame,
  contactWindow,
  movieClock,
  presentationTimes,
} from "../../src/domain/golf/swingFrames";

function word(n: number) {
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
}
function atom(name: string, ...payload: number[][]) {
  const bytes = payload.flat();
  return [
    ...word(bytes.length + 8),
    ...Array.from(name, (c) => c.charCodeAt(0)),
    ...bytes,
  ];
}
function video(count = 2, ctts: number[] = []) {
  const h = atom("hdlr", word(0), word(0), word(0x76696465));
  const header = atom("mdhd", word(0), word(0), word(0), word(1000));
  const decode = atom(
    "stts",
    word(0),
    word(2),
    word(count),
    word(40),
    word(2),
    word(20),
  );
  return atom(
    "trak",
    atom("mdia", h, header, atom("minf", atom("stbl", decode, ctts))),
  );
}
describe("frame navigation", () => {
  it("finds presentation times after a media payload and steps through variable frame durations", async () => {
    const file = new Blob([
      new Uint8Array([...atom("mdat", word(0)), ...atom("moov", video())]),
    ]);
    const times = await movieClock(file, 120);
    expect(times).toEqual([0, 40, 80, 100]);
    expect(adjacentFrame(61, 1, 120, times, 33)).toBe(80);
    expect(adjacentFrame(80, -1, 120, times, 33)).toBe(40);
    expect(adjacentFrame(110, 1, 120, times, 33)).toBe(100);
    expect(adjacentFrame(1, -1, 120, times, 33)).toBe(0);
  });
  it("orders decoded frames by presentation offsets and rejects unsafe timing tables", () => {
    const offsets = atom(
      "ctts",
      word(0x01000000),
      word(3),
      word(1),
      word(41),
      word(1),
      word(-40),
      word(2),
      word(0),
    );
    const parse = (bytes: number[], duration = 120) =>
      presentationTimes(new DataView(Uint8Array.from(bytes).buffer), duration);
    expect(parse(video(2, offsets))).toEqual([0, 41, 80, 100]);
    expect(parse(video(12001))).toBeNull();
    expect(parse(video(), 105)).toBeNull();
    expect(parse(video().slice(0, -1))).toBeNull();
    expect(parse(video(2, atom("ctts", word(0), word(99999))))).toBeNull();
  });
  it("moves steadily through fractional exposures with no timing table", () => {
    let ms = 0;
    for (let i = 0; i < 12; i++)
      ms = adjacentFrame(ms, 1, 1200, null, 1000 / 30);
    expect(ms).toBe(400);
    expect(adjacentFrame(ms, -1, 1200, null, 1000 / 30)).toBe(367);
    expect(adjacentFrame(1198, 1, 1200, null, 40)).toBe(1199);
  });
  it("keeps a strike loop in the clip for both real time and slow motion", () => {
    expect(contactWindow(1900, 2000, 2120)).toEqual({
      from: 1850,
      to: 2119,
      impact: true,
    });
    expect(contactWindow(20, 100, 670)).toEqual({
      from: 0,
      to: 225,
      impact: true,
    });
    expect(contactWindow(1350, 3200, 9000)).toEqual({
      from: 2300,
      to: 4100,
      impact: true,
    });
  });
});
