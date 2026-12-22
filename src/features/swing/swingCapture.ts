import {
  measureMotion,
  type MotionSample,
} from "../../domain/golf/swingMotion";
import {
  clearSwing,
  swingWindow,
  watchSwing,
} from "../../domain/golf/swingReplay";
import type { SwingMarks } from "../../domain/golf/swing";
import type { LoopRange } from "../../domain/golf/swingFrames";
import { grayscale } from "./motion";

// Motion only. Don't load the pose model or run expensive shaft searches
// in a camera preview or during an automatic trim.
function readActivity(
  video: HTMLVideoElement,
  onFrame: (s: MotionSample) => void,
  start?: number,
) {
  const image = grayscale(video, 216);
  if (!image) return () => {};
  let previous: Uint8Array | null = null;
  let last = -1,
    id = 0,
    closed = false;
  const byFrame = typeof video.requestVideoFrameCallback === "function";
  function next() {
    if (!closed)
      id = byFrame
        ? video.requestVideoFrameCallback(tick)
        : requestAnimationFrame(tick);
  }
  function tick(now: number, meta?: VideoFrameCallbackMetadata) {
    if (closed || !image) return;
    const ms = Math.round(
      start === undefined
        ? (meta?.mediaTime ?? video.currentTime) * 1000
        : now - start,
    );
    if (
      !document.hidden &&
      !video.paused &&
      !video.seeking &&
      video.readyState >= 2 &&
      ms >= 0 &&
      (last < 0 || ms - last >= 24)
    ) {
      try {
        const frame = image.read();
        const sample = previous
          ? measureMotion(frame, previous, last, ms)
          : null;
        previous ??= new Uint8Array(frame.gray.length);
        previous.set(frame.gray);
        last = ms;
        if (sample) onFrame(sample);
      } catch {
        // A playback-only decoder still allows manual recording and replay.
        stop();
        return;
      }
    }
    next();
  }
  function stop() {
    closed = true;
    if (byFrame) video.cancelVideoFrameCallback(id);
    else cancelAnimationFrame(id);
    image?.close();
    previous = null;
  }
  next();
  return stop;
}

// Only padded files benefit from a preliminary scan. The visible video
// remains paused and fully available. Any interaction cancels the attempt.
export function findLoop(
  source: HTMLVideoElement,
  duration: number,
  ready: (range: LoopRange) => void,
) {
  if (
    duration < 4000 ||
    document.hidden ||
    !source.currentSrc.startsWith("blob:")
  )
    return;
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  const samples: MotionSample[] = [];
  let dispose: (() => void) | undefined,
    closed = false;
  // At 3x a single missed refresh can exceed clearSwing's continuity
  // limit. Give short, padded clips a full pass at their original rate.
  const rate = duration <= 9000 ? 1 : 2;
  const timeout = window.setTimeout(stop, Math.ceil(duration / rate) + 2000);
  function stop() {
    if (closed) return;
    closed = true;
    dispose?.();
    clearTimeout(timeout);
    document.removeEventListener("visibilitychange", stop);
    document.removeEventListener("pointerdown", stop, true);
    document.removeEventListener("keydown", stop, true);
    source.removeEventListener("play", stop);
    source.removeEventListener("seeking", stop);
    video.onended = video.onloadeddata = video.onerror = null;
    video.pause();
    video.removeAttribute("src");
    video.load();
  }
  document.addEventListener("visibilitychange", stop);
  document.addEventListener("pointerdown", stop, true);
  document.addEventListener("keydown", stop, true);
  source.addEventListener("play", stop);
  source.addEventListener("seeking", stop);
  video.onloadeddata = () => {
    if (closed) return;
    try {
      video.playbackRate = rate;
      dispose = readActivity(video, (s) => {
        if (samples.length < 1300) samples.push(s);
      });
      void video.play().catch(stop);
    } catch {
      stop();
    }
  };
  video.onended = () => {
    stop();
    if (
      document.hidden ||
      !source.paused ||
      source.currentTime > 0.01 ||
      !source.isConnected
    )
      return;
    const marks = clearSwing(samples, duration);
    if (!marks) return;
    const range = swingWindow(marks, duration);
    if (range.from + duration - range.to >= 800) ready(range);
  };
  video.onerror = stop;
  video.src = source.currentSrc;
  return stop;
}

export type Capture = { file: File; detected: SwingMarks | null };
export const recordingLimit = 25;
export function recordingFormat() {
  if (
    !navigator.mediaDevices?.getUserMedia ||
    typeof MediaRecorder === "undefined" ||
    typeof MediaRecorder.isTypeSupported !== "function"
  )
    return null;
  return (
    [
      "video/mp4;codecs=avc1.42E01E",
      "video/mp4",
      "video/webm;codecs=vp8",
      "video/webm",
    ].find((type) => MediaRecorder.isTypeSupported(type)) ?? null
  );
}

export function recordTake(
  video: HTMLVideoElement,
  stream: MediaStream,
  mimeType: string,
  update: (seconds: number) => void,
  finishing: () => void,
  review: (take: Capture) => void,
  fail: () => void,
) {
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: 6_000_000,
  });
  const chunks: Blob[] = [];
  let size = 0,
    closed = false,
    ending = false,
    detected: SwingMarks | null = null;
  let tick = 0,
    timer = 0;
  let release: (() => void) | undefined;
  function cleanup() {
    release?.();
    release = undefined;
    clearInterval(tick);
    clearTimeout(timer);
  }
  function discard() {
    closed = true;
    cleanup();
    recorder.ondataavailable = recorder.onerror = recorder.onstop = null;
    if (recorder.state !== "inactive") recorder.stop();
    chunks.length = 0;
  }
  function error() {
    if (closed) return;
    discard();
    fail();
  }
  function stop() {
    if (closed || ending) return;
    ending = true;
    cleanup();
    finishing();
    timer = window.setTimeout(error, 4000);
    if (recorder.state === "inactive") return error();
    recorder.stop();
  }
  recorder.ondataavailable = (e) => {
    if (!e.data.size || closed) return;
    size += e.data.size;
    if (size > 48 * 1024 * 1024) return error();
    chunks.push(e.data);
  };
  recorder.onerror = error;
  recorder.onstop = () => {
    if (closed) return;
    if (!ending || !chunks.length || document.hidden) return error();
    const file = new File(chunks, "", { type: chunks[0]!.type || mimeType });
    discard();
    review({ file, detected });
  };
  recorder.start(1000);
  const start = performance.now();
  const check = watchSwing();
  tick = window.setInterval(
    () => update(Math.floor((performance.now() - start) / 1000)),
    250,
  );
  timer = window.setTimeout(stop, recordingLimit * 1000);
  try {
    release = readActivity(
      video,
      (sample) => {
        detected = check(sample);
        if (detected) stop();
      },
      start,
    );
  } catch {
    // The camera can still record and stop manually without frame callbacks.
    release = undefined;
  }
  return { stop, discard };
}
