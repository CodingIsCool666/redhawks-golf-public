import { findSetupLines } from "../../domain/golf/setupLines";
import type { BodyGuides } from "../../domain/golf/bodyGuides";
import type { PoseRequest, PoseResult } from "./pose-worker";
import type { SwingAngle } from "./points";

// The single-channel silhouette needs aligned rows. Odd portrait widths
// can otherwise trap inside the WASM runtime.
export function frameSize(
  width: number,
  height: number,
  maxWidth: number,
  maxHeight: number,
) {
  const scale = Math.min(1, maxHeight / height, maxWidth / width);
  const aligned = (pixels: number) =>
    Math.max(4, 4 * Math.round((pixels * scale) / 4));
  return { width: aligned(width), height: aligned(height) };
}

// One bounded read shared by both detectors. Never store this in React state.
// A decoder that cannot provide a still must leave manual drawing available.
export function readSetup(video: HTMLVideoElement | null, angle: SwingAngle) {
  if (!video || video.readyState < 2 || video.seeking || !video.videoHeight)
    return null;
  const canvas = document.createElement("canvas");
  const size = frameSize(video.videoWidth, video.videoHeight, 780, 440);
  canvas.width = size.width;
  canvas.height = size.height;
  try {
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    return { image, lines: findSetupLines(image, angle === "faceOn") };
  } catch {
    // Some phone browsers play a clip but restrict canvas access.
    return null;
  } finally {
    canvas.width = canvas.height = 0;
  }
}

export function scanBody(image: ImageData, signal: AbortSignal) {
  return new Promise<BodyGuides | null | "unavailable">((resolve) => {
    if (!window.Worker || !window.OffscreenCanvas || signal.aborted) {
      resolve("unavailable");
      return;
    }
    let worker: Worker | undefined;
    const timeout = window.setTimeout(fail, 45000);
    function finish(result: BodyGuides | null | "unavailable") {
      window.clearTimeout(timeout);
      signal.removeEventListener("abort", fail);
      worker?.terminate();
      resolve(result);
    }
    function fail() {
      finish("unavailable");
    }
    try {
      worker = new Worker(new URL("./pose-worker.ts", import.meta.url), {
        type: "module",
        name: "setup-guides",
      });
      signal.addEventListener("abort", fail, { once: true });
      worker.onerror = fail;
      worker.onmessage = ({ data }: MessageEvent<PoseResult>) => {
        if (data.state === "ready") {
          try {
            worker?.postMessage(
              { image, playback: false } satisfies PoseRequest,
              [image.data.buffer],
            );
          } catch {
            fail();
          }
        } else if (data.state === "guides") finish(data.guides);
        else fail();
      };
    } catch {
      fail();
    }
  });
}
