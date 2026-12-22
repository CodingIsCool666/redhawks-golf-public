import {
  deliveryFrames,
  parallelShaft,
  foreshortenedDelivery,
  type ShaftReading,
} from "../../domain/golf/delivery";
import { clubTracker } from "../../domain/golf/clubhead";
import type { TrailPoint } from "../../domain/golf/clubTrail";
import {
  analyzeMotion,
  measureMotion,
  type MotionSample,
  type MotionAnalysis,
} from "../../domain/golf/swingMotion";

type Recorder = () => ((point: TrailPoint) => void) | undefined;

export function grayscale(video: HTMLVideoElement, maxHeight = 360) {
  if (!video.videoWidth || !video.videoHeight) return null;
  const scale = Math.min(
    maxHeight / video.videoHeight,
    (maxHeight * (16 / 9)) / video.videoWidth,
    1,
  );
  const width = Math.round(video.videoWidth * scale);
  const height = Math.round(video.videoHeight * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || width < 2 || height < 2) return null;
  ctx.imageSmoothingQuality = "high";
  // Some video decoders sample only one small neighborhood when shrinking
  // HD directly to 360p. Halve an intermediate image to retain thin shafts
  // and reduce shimmering grass without reading full-resolution pixels.
  const buffer = document.createElement("canvas");
  buffer.width = width * 2;
  buffer.height = height * 2;
  const intermediate = scale < 0.5 ? buffer.getContext("2d") : null;
  const gray = new Uint8Array(width * height);

  return {
    read() {
      if (intermediate)
        intermediate.drawImage(video, 0, 0, buffer.width, buffer.height);
      ctx.drawImage(intermediate ? buffer : video, 0, 0, width, height);
      const data = ctx.getImageData(0, 0, width, height).data;
      for (let i = 0; i < gray.length; i++)
        gray[i] =
          ((data[4 * i] ?? 0) +
            2 * (data[4 * i + 1] ?? 0) +
            (data[4 * i + 2] ?? 0)) >>
          2;

      return { width, height, gray };
    },
    close() {
      canvas.width = canvas.height = buffer.width = buffer.height = 0;
    },
  };
}

// Read from the visible video at most 67 times per second. Both the trail
// and the optional analysis use the same decoded pixels and media clock.
export function readFrames(
  video: HTMLVideoElement,
  fail: () => void,
  recorder?: Recorder,
  scan?: (sample: MotionSample) => void,
) {
  const source = grayscale(video);
  if (!source) return null;
  const read = source.read;
  let previous: Uint8Array | null = null;
  let track: ReturnType<typeof clubTracker> | null = null;
  let last = -100;
  let handle = 0;
  let stopped = false;
  const frameCallback = typeof video.requestVideoFrameCallback === "function";
  function tick(_now: number, meta?: VideoFrameCallbackMetadata) {
    if (stopped) return;
    const ms = Math.round((meta?.mediaTime ?? video.currentTime) * 1000);
    if (
      !video.paused &&
      !video.seeking &&
      video.readyState >= 2 &&
      !document.hidden &&
      Math.abs(ms - last) >= 15
    ) {
      let frame;
      try {
        frame = read();
      } catch {
        // Some decoders allow playback but cannot expose pixels.
        fail();
        return;
      }
      const { gray } = frame;
      const sample =
        scan && previous && ms > last
          ? measureMotion(frame, previous, last, ms)
          : null;
      const trail = recorder?.();
      if (trail || scan) {
        track ??= clubTracker(gray.slice());
        const head = track(
          frame,
          ms,
          sample
            ? (reading) => {
                sample.shaft = reading;
              }
            : undefined,
        );
        if (head && sample) sample.head = head;
        if (head && trail) trail({ ...head, ms });
      } else track = null;
      if (scan) {
        if (sample) scan(sample);
        previous ??= new Uint8Array(gray.length);
        previous.set(gray);
      }
      last = ms;
    }
    handle = frameCallback
      ? video.requestVideoFrameCallback(tick)
      : requestAnimationFrame(tick);
  }
  handle = frameCallback
    ? video.requestVideoFrameCallback(tick)
    : requestAnimationFrame(tick);
  return () => {
    stopped = true;
    if (frameCallback) video.cancelVideoFrameCallback(handle);
    else cancelAnimationFrame(handle);
    source.close();
  };
}

// A single forward pass avoids a long chain of random seeks in a phone's
// HEVC decoder. A hidden tab, cancel or decoder failure discards the scan.
export function indexMotion(
  video: HTMLVideoElement,
  duration: number,
  signal: AbortSignal,
  progress: (ms: number) => void,
  recorder?: Recorder,
): Promise<ReturnType<typeof analyzeMotion>> {
  return new Promise((resolve) => {
    if (signal.aborted || document.hidden)
      return resolve({ motion: [], marks: null });
    const samples: MotionSample[] = [];
    const speed = video.playbackRate;
    // A short downswing can span just a few display refreshes. Allow
    // extra decode time for analysis without slowing normal replay.
    const rate = duration <= 4000 ? 0.5 : 1;
    const timer = window.setTimeout(stop, duration / rate + 4500);
    const release = readFrames(video, stop, recorder, (sample) => {
      samples.push(sample);
      progress(sample.to);
    });
    let closed = false;
    function stop() {
      if (closed) return;
      closed = true;
      window.clearTimeout(timer);
      release?.();
      signal.removeEventListener("abort", stop);
      document.removeEventListener("visibilitychange", stop);
      video.removeEventListener("ended", stop);
      video.removeEventListener("error", stop);
      const complete = video.ended && !signal.aborted && !document.hidden;
      video.pause();
      video.playbackRate = speed;
      resolve(
        complete
          ? analyzeMotion(samples, duration)
          : { motion: [], marks: null },
      );
    }
    if (!release) return stop();
    video.addEventListener("ended", stop);
    video.addEventListener("error", stop);
    document.addEventListener("visibilitychange", stop);
    signal.addEventListener("abort", stop, { once: true });
    video.currentTime = 0;
    video.playbackRate = rate;
    void video.play().catch(stop);
  });
}

export const unreadable =
  "This video can’t play here. Try a short H.264 MP4 from your camera.";

export async function fileIssue(file: File) {
  if (file.size > 150 * 1024 * 1024)
    return "Choose a smaller clip (up to 150 MB). Trim it to one swing.";
  // Only allow local media containers. A text playlist can point at remote URLs.
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const signature = String.fromCharCode(...head.slice(4, 8));
  const webm =
    head[0] === 0x1a &&
    head[1] === 0x45 &&
    head[2] === 0xdf &&
    head[3] === 0xa3;
  return webm || ["ftyp", "moov", "mdat", "wide"].includes(signature)
    ? null
    : unreadable;
}

// Playback can skip the only level exposure, especially for 120/240 fps
// files. Recheck a bounded window on a second, muted, local decoder so
// seeking cannot flash the visible clip. Keep the first estimate on failure.
export function refineDelivery(
  original: HTMLVideoElement,
  result: MotionAnalysis,
  clock: readonly number[] | null,
  signal: AbortSignal,
) {
  const marks = result.marks;
  if (
    !marks ||
    !clock ||
    signal.aborted ||
    document.hidden ||
    !original.currentSrc.startsWith("blob:")
  )
    return Promise.resolve(result);
  const { start, top, impact } = marks;
  const times = deliveryFrames(clock, top, impact);
  if (times.length < 4) return Promise.resolve(result);
  return new Promise<MotionAnalysis>((resolve) => {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    let source: ReturnType<typeof grayscale> = null,
      track: ReturnType<typeof clubTracker> | null = null,
      index = 0,
      closed = false;
    const readings: { to: number; shaft: ShaftReading }[] = [];
    const timer = window.setTimeout(cancel, 1600);
    function finish(value: MotionAnalysis) {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      document.removeEventListener("visibilitychange", cancel);
      video.onloadeddata = video.onseeked = video.onerror = null;
      source?.close();
      video.removeAttribute("src");
      video.load();
      resolve(value);
    }
    function cancel() {
      finish(result);
    }
    function advance() {
      const time = times[index];
      if (time === undefined) {
        const level = parallelShaft(readings, top, impact);
        const estimate = level ?? foreshortenedDelivery(readings, top, impact);
        if (estimate !== null)
          finish({
            ...result,
            marks: { start, top, impact, delivery: estimate },
            parallel: level !== null,
          });
        else finish(result);
        return;
      }
      video.currentTime = (time + 1) / 1000;
    }
    signal.addEventListener("abort", cancel, { once: true });
    document.addEventListener("visibilitychange", cancel);
    video.onerror = cancel;
    video.onloadeddata = () => {
      video.onloadeddata = null;
      source = grayscale(video);
      if (!source) return cancel();
      video.onseeked = () => {
        if (!source || closed) return;
        const to = times[index++];
        if (to === undefined) return cancel();
        try {
          const frame = source.read();
          track ??= clubTracker(frame.gray.slice());
          track(frame, to, (shaft) => readings.push({ to, shaft }));
          advance();
        } catch {
          cancel();
        }
      };
      advance();
    };
    video.src = original.currentSrc;
  });
}
