// Read only timing metadata. Limit input sizes, nesting and sample counts
// independently of untrusted box lengths and the reported clip duration.
type Box = { start: number; end: number; type: string };
function box(view: DataView, start: number, limit: number): Box | null {
  if (start + 8 > limit || start + 8 > view.byteLength) return null;
  let size = view.getUint32(start);
  const type = String.fromCharCode(
    ...new Uint8Array(view.buffer, view.byteOffset + start + 4, 4),
  );
  let header = 8;
  if (size === 1) {
    if (
      start + 16 > limit ||
      start + 16 > view.byteLength ||
      view.getUint32(start + 8) !== 0
    )
      return null;
    size = view.getUint32(start + 12);
    header = 16;
  }
  if (!size) size = limit - start;
  if (size < header || size > limit - start) return null;
  return { start: start + header, end: start + size, type };
}

export async function movieClock(file: Blob, duration: number) {
  // Skip the media payload, including files with moov at the end.
  for (let pos = 0, i = 0; i < 80 && pos + 8 <= file.size; i++) {
    const header = new DataView(await file.slice(pos, pos + 16).arrayBuffer());
    const next = box(header, 0, file.size - pos);
    if (!next) return null;
    if (next.type === "moov") {
      if (next.end - next.start > 3_000_000) return null;
      return presentationTimes(
        new DataView(
          await file.slice(pos + next.start, pos + next.end).arrayBuffer(),
        ),
        duration,
      );
    }
    pos += next.end;
  }
  return null;
}
export function presentationTimes(
  view: DataView,
  duration: number,
): number[] | null {
  const children = (node: Box, type: string) => {
    const result: Box[] = [];
    for (let pos = node.start, i = 0; pos < node.end && i < 256; i++) {
      const b = box(view, pos, node.end);
      if (!b) break;
      if (b.type === type) result.push(b);
      pos = b.end;
    }
    return result;
  };
  const one = (node: Box | undefined, type: string) =>
    node && children(node, type)[0];
  const root = { start: 0, end: view.byteLength, type: "moov" };
  for (const track of children(root, "trak").slice(0, 8)) {
    const mdia = one(track, "mdia"),
      handler = one(mdia, "hdlr"),
      header = one(mdia, "mdhd");
    if (
      !handler ||
      handler.start + 12 > handler.end ||
      view.getUint32(handler.start + 8) !== 0x76696465 ||
      !header ||
      header.start >= header.end
    )
      continue;
    const offset = header.start + (view.getUint8(header.start) === 1 ? 20 : 12);
    if (offset + 4 > header.end) return null;
    const scale = view.getUint32(offset);
    const stbl = one(one(mdia, "minf"), "stbl");
    const decode = one(stbl, "stts"),
      composition = one(stbl, "ctts");
    if (!scale || !decode) return null;
    const expand = (b: Box, signed = false) => {
      if (b.start + 8 > b.end) return null;
      const n = view.getUint32(b.start + 4);
      if (n > 12000 || b.start + 8 + 8 * n > b.end) return null;
      const times: number[] = [];
      for (let i = 0; i < n; i++) {
        const j = b.start + 8 + i * 8;
        const count = view.getUint32(j),
          value = signed ? view.getInt32(j + 4) : view.getUint32(j + 4);
        if (!count || count > 12000 - times.length) return null;
        for (let k = 0; k < count; k++) times.push(value);
      }
      return times;
    };
    const lengths = expand(decode);
    const offsets =
      composition && composition.start < composition.end
        ? expand(composition, view.getUint8(composition.start) === 1)
        : null;
    if (!lengths?.length || (composition && offsets?.length !== lengths.length))
      return null;
    let clock = 0;
    const frames = lengths.map((length, i) => {
      const pts = clock + (offsets?.[i] ?? 0);
      clock += length;
      return pts;
    });
    // A trim, speed ramp or edit list with a different duration is unsafe
    // to map directly. Fall back to observed presentation timestamps.
    if (Math.abs((clock / scale) * 1000 - duration) > 3) return null;
    frames.sort((a, b) => a - b);
    const origin = frames[0] ?? 0;
    const ms = frames.map((pts) => Math.ceil(((pts - origin) * 1000) / scale));
    return ms.every((t, i) => t < duration && t > (ms[i - 1] ?? -1))
      ? ms
      : null;
  }
  return null;
}

export function adjacentFrame(
  ms: number,
  delta: -1 | 1,
  limit: number,
  frames: readonly number[] | null,
  interval: number,
) {
  if (frames?.length) {
    const next = frames.findIndex((t) => t > ms);
    const index = (next < 0 ? frames.length : next) - 1 + delta;
    return frames[Math.max(0, Math.min(index, frames.length - 1))] ?? 0;
  }
  // Land just inside the new frame so 33.333 ms never rounds back to 33.
  const frame = Math.floor((ms + 0.001) / interval);
  const target = Math.ceil((frame + delta) * interval - 0.001);
  return Math.min(limit - 1, Math.max(0, target));
}

export type LoopRange = { from: number; to: number; impact?: boolean };
export function contactWindow(
  delivery: number,
  impact: number,
  duration: number,
): LoopRange {
  const span = Math.max(
    125,
    Math.min(900, Math.round((impact - delivery) * 1.5)),
  );
  return {
    from: Math.max(0, impact - span),
    to: Math.min(duration - 1, impact + span),
    impact: true,
  };
}

export function seconds(ms: number) {
  return (ms / 1000).toFixed(2) + " s";
}
