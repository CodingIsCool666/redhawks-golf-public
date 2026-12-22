import { expect, it } from "vitest";
import { sameVideo } from "../../src/features/swing/sameVideo";

it("only reuses analysis for byte-identical clips, including the last chunk", async () => {
  const task = new AbortController();
  const prefix = new Uint8Array(1024 * 1024);
  const a = new File([prefix, "a"], "clip.mp4");
  const copy = new File([prefix, "a"], "copy.mp4");
  const other = new File([prefix, "b"], "clip.mp4");
  expect(await sameVideo(a, copy, task.signal)).toBe(true);
  expect(await sameVideo(a, other, task.signal)).toBe(false);
  task.abort();
  expect(await sameVideo(a, copy, task.signal)).toBe(false);
});
