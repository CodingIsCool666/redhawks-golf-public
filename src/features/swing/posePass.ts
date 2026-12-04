import { useEffect, useRef, useState } from "react";
import { checkTimes, corroborate } from "../../domain/golf/swingEvidence";
import type { MotionAnalysis } from "../../domain/golf/swingMotion";
import { passTimes, type PosePass } from "../../domain/golf/swingSequence";
import type { SwingMarks } from "../../domain/golf/swing";
import type { PoseRequest, PoseResult } from "./pose-worker";
import { frameSize } from "./guideFrame";

type Source = {
  file: File;
  duration: number;
  marks?: SwingMarks;
  playhead?: number;
};

// A private decoder keeps repeated seeks away from the visible film.
// Keep only the landmarks. One frame is in flight, with no frame queue.
function scan(
  source: Source,
  stamps: boolean,
  signal: AbortSignal,
  progress: (n: number) => void,
  selected?: number[],
) {
  return new Promise<PosePass | null>((resolve) => {
    if (
      !window.Worker ||
      !window.OffscreenCanvas ||
      signal.aborted ||
      document.hidden
    )
      return resolve(null);
    const video = document.createElement("video");
    video.playsInline = true;
    video.muted = true;
    video.preload = "auto";
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return resolve(null);
    const times =
      selected ??
      passTimes(source.duration, source.marks, stamps, source.playhead);
    const result: PosePass = { frames: [], aspect: 1 };
    let worker: Worker | undefined,
      url = "",
      timer = 0,
      inFlight = false,
      stopped = false;
    function finish(pass: PosePass | null) {
      if (stopped) return;
      stopped = true;
      signal.removeEventListener("abort", abort);
      document.removeEventListener("visibilitychange", abort);
      clearTimeout(timer);
      worker?.terminate();
      video.onseeked = video.onloadeddata = video.onerror = null;
      video.removeAttribute("src");
      video.load();
      if (url) URL.revokeObjectURL(url);
      canvas.width = canvas.height = 0;
      resolve(pass);
    }
    function abort() {
      finish(null);
    }
    const timeout = (ms: number) => {
      clearTimeout(timer);
      timer = window.setTimeout(abort, ms);
    };
    function read() {
      if (!worker || !ctx || stopped || inFlight) return;
      inFlight = true;
      const ms = times[result.frames.length];
      if (ms === undefined) return abort();
      try {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
        worker.postMessage(
          { image, ms, club: !stamps, playback: false } satisfies PoseRequest,
          [image.data.buffer],
        );
      } catch {
        abort();
      }
    }
    function advance() {
      const ms = times[result.frames.length];
      if (ms === undefined)
        return finish(
          result.frames.filter((frame) => frame.pose).length >= 2
            ? result
            : null,
        );
      timeout(8000);
      if (Math.abs(video.currentTime * 1000 - ms) < 0.1) read();
      else video.currentTime = ms / 1000;
    }
    signal.addEventListener("abort", abort, { once: true });
    document.addEventListener("visibilitychange", abort);
    video.onerror = abort;
    video.onloadeddata = () => {
      video.onloadeddata = null;
      if (stopped) return;
      try {
        result.aspect = video.videoWidth / video.videoHeight;
        const size = frameSize(video.videoWidth, video.videoHeight, 576, 576);
        canvas.width = size.width;
        canvas.height = size.height;
        video.onseeked = read;
        worker = new Worker(new URL("./pose-worker.ts", import.meta.url), {
          type: "module",
        });
        worker.onerror = abort;
        worker.onmessage = ({ data }: MessageEvent<PoseResult>) => {
          if (stopped) return;
          if (data.state === "failed") return abort();
          if (data.state === "pose") {
            if (!inFlight) return;
            inFlight = false;
            const ms = times[result.frames.length];
            if (ms === undefined) return abort();
            result.frames.push({ ms, pose: data.pose, shaft: data.shaft });
            progress(result.frames.length / times.length);
          }
          advance();
        };
      } catch {
        abort();
      }
    };
    timeout(45000);
    try {
      url = URL.createObjectURL(source.file);
      video.src = url;
    } catch {
      abort();
    }
  });
}
// Analyze swing can corroborate ambiguous motion from the existing
// on-device model. Slow first load or no worker must never block replay.
export async function checkGrip(
  source: Source,
  result: MotionAnalysis,
  clock: readonly number[] | null,
  signal: AbortSignal,
) {
  const marks = result.marks ?? result.candidate;
  if (!marks || signal.aborted || document.hidden) return result;
  const times = checkTimes(
    marks,
    source.duration,
    clock,
    !!result.missingStart || !result.marks,
  );
  const task = new AbortController();
  const stop = () => task.abort();
  const timer = window.setTimeout(stop, 3200);
  signal.addEventListener("abort", stop, { once: true });
  try {
    const pass = await scan(source, false, task.signal, () => {}, times);
    return pass ? corroborate(result, pass, source.duration) : result;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}

type PassState =
  | { status: "idle" | "failed" }
  | { status: "running"; progress: number }
  | { status: "ready"; first: PosePass; second: PosePass | null };
export function usePosePass() {
  const task = useRef<AbortController | null>(null);
  const [state, setState] = useState<PassState>({ status: "idle" });
  useEffect(() => () => task.current?.abort(), []);
  function reset() {
    task.current?.abort();
    task.current = null;
    setState({ status: "idle" });
  }
  async function run(source: Source, partner?: Source) {
    task.current?.abort();
    const abort = new AbortController();
    task.current = abort;
    const progress = (n: number) => {
      if (!abort.signal.aborted)
        setState({ status: "running", progress: Math.round(n * 100) });
    };
    progress(0);
    const first = await scan(source, !!partner, abort.signal, (n) =>
      progress(partner ? n / 2 : n),
    );
    const second =
      first && partner
        ? await scan(partner, true, abort.signal, (n) => progress(0.5 + n / 2))
        : null;
    if (abort.signal.aborted) return;
    setState(
      first && (!partner || second)
        ? { status: "ready", first, second }
        : { status: "failed" },
    );
    task.current = null;
  }
  return { state, run, reset };
}
