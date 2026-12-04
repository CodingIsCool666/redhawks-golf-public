import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type RefObject,
} from "react";
import { trackFrame, type PoseSample } from "../../domain/golf/swingJoints";
import { fitSwing, type FittedPose } from "../../domain/golf/swingFit";
import {
  orientation,
  trackFigure,
  type FigureSample,
} from "../../domain/golf/swingTracking";
import { traceClub, type Stroke } from "../../domain/golf/swingTrace";
import { jointAngles, kneePlot } from "../../domain/golf/jointAngles";
import type { PoseRequest, PoseResult } from "./pose-worker";
import { frameSize } from "./guideFrame";

export type VideoRef = RefObject<HTMLVideoElement | null>;
type Frame =
  | { state: "loading" | "missing" | "failed" | "unsupported" }
  | { state: "seeking"; figure: FigureSample | null }
  | ({
      state: "tracked";
      figure: FigureSample | null;
      figureHeld: boolean;
      picture: HTMLCanvasElement | null;
      stroke: Stroke | null;
      measurements: ReturnType<typeof jointAngles> | null;
      plot: { left: string; right: string } | null;
    } & Pick<
      NonNullable<ReturnType<typeof trackFrame>>,
      "pose" | "held" | "transition" | "time"
    >);
export function useTrackedJoints(
  ref: VideoRef,
  enabled: boolean,
  attempt: number,
  trail: boolean,
  overlay: boolean,
  angles: boolean,
) {
  const [frame, setFrame] = useState<Frame>({ state: "loading" });
  const showClub = useEffectEvent(() => trail);
  const showPicture = useEffectEvent(() => overlay);
  const showAngles = useEffectEvent(() => overlay && angles);
  const refresh = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const source = ref.current;
    if (!source) return;
    const video = source;
    const canvas = document.createElement("canvas");
    const size = frameSize(video.videoWidth, video.videoHeight, 576, 576);
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const aspect = video.videoWidth / video.videoHeight;
    // A detector result belongs to the decoded image it saw. On fast
    // swings even a single frame of lag can put the arms on empty grass.
    // Keep one frame for presentation and one for the in-flight request.
    const buffers = [
      document.createElement("canvas"),
      document.createElement("canvas"),
    ] as const;
    const displaySize = frameSize(
      video.videoWidth,
      video.videoHeight,
      1152,
      1152,
    );
    let picture: HTMLCanvasElement | null = null;
    let fit: FittedPose | undefined;
    let figure: FigureSample | null = null;
    let facing: {
      time: number;
      direction: ReturnType<typeof orientation>;
    } | null = null;
    function nearbyDirection(time: number) {
      return facing && Math.abs(time - facing.time) <= 220
        ? { axis: facing.direction, elapsedMs: Math.abs(time - facing.time) }
        : undefined;
    }
    let stroke: Stroke | null = null;
    let recordKnees = kneePlot();
    let sentClub = false;
    let worker: Worker | undefined;
    let raf = 0,
      timeout = 0,
      stopped = false,
      ready = false,
      busy = false;
    let requested = -1,
      videoCallback = 0,
      revision = 0,
      inFlight = 0;
    let previous: PoseSample | null = null;
    function cancelTick() {
      cancelAnimationFrame(raf);
      if (videoCallback) video.cancelVideoFrameCallback(videoCallback);
      videoCallback = 0;
    }
    function stop() {
      stopped = true;
      cancelAnimationFrame(setup);
      cancelTick();
      clearTimeout(timeout);
      worker?.terminate();
      canvas.width = canvas.height = 0;
      for (const b of buffers) b.width = b.height = 0;
      picture = null;
      fit = undefined;
      figure = null;
      facing = null;
      stroke = null;
      previous = null;
    }
    function fail() {
      if (!stopped) {
        stop();
        setFrame({ state: "failed" });
      }
    }
    function sample(mediaTime = video.currentTime) {
      if (
        stopped ||
        !ready ||
        !worker ||
        !ctx ||
        busy ||
        video.seeking ||
        video.readyState < 2
      )
        return;
      const time = Math.round(mediaTime * 1000);
      if (
        (time === requested && sentClub === showClub()) ||
        (!video.paused && time > requested && time - requested < 16)
      )
        return;
      try {
        if (!video.paused && showPicture()) {
          picture = picture === buffers[0] ? buffers[1] : buffers[0];
          if (
            picture.width !== displaySize.width ||
            picture.height !== displaySize.height
          ) {
            picture.width = displaySize.width;
            picture.height = displaySize.height;
          }
          const copy = picture.getContext("2d");
          if (copy) copy.drawImage(video, 0, 0, picture.width, picture.height);
          else picture = null;
        } else picture = null;
        ctx.drawImage(picture ?? video, 0, 0, canvas.width, canvas.height);
        const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const playback =
          !video.paused &&
          requested >= 0 &&
          time > requested &&
          time - requested <= 250;
        busy = true;
        inFlight = revision;
        requested = time;
        timeout = window.setTimeout(fail, 8000);
        sentClub = showClub();
        const direction = !playback && nearbyDirection(time);
        worker.postMessage(
          {
            image,
            playback,
            ms: time,
            club: sentClub,
            ...(direction ? { direction } : {}),
          } satisfies PoseRequest,
          [image.data.buffer],
        );
      } catch {
        fail();
      }
    }
    function schedule() {
      if (stopped || video.paused) return;
      // In slow motion a single decoded image can cover several screen
      // refreshes. Run inference once and animate between estimates.
      if (typeof video.requestVideoFrameCallback === "function") {
        videoCallback = video.requestVideoFrameCallback((_, meta) => {
          sample(meta.mediaTime);
          schedule();
        });
      } else
        raf = requestAnimationFrame(() => {
          sample();
          schedule();
        });
    }
    function play() {
      if (!ready) return;
      cancelTick();
      sample();
      schedule();
    }
    function invalidate() {
      revision++;
      recordKnees = kneePlot();
      previous = null;
      fit = undefined;
      stroke = null;
      figure = null;
      if (!stopped && ready)
        setFrame((old) => ({
          state: "seeking",
          figure: "figure" in old ? old.figure : null,
        }));
      cancelTick();
    }
    function moved() {
      invalidate();
      requested = -1;
      play();
    }
    // Stopping on the next frame is still the same swing. Recheck the
    // paused picture, but only a seek should discard the recent trace.
    function paused() {
      cancelTick();
      if (stopped || video.seeking) return;
      if (Math.round(video.currentTime * 1000) === requested) {
        setFrame((old) =>
          old.state === "tracked"
            ? {
                ...old,
                picture: null,
                transition: 0,
                figure: old.figureHeld ? null : old.figure,
                figureHeld: false,
              }
            : old,
        );
      }
      if (!busy && (!figure || figure.time !== requested)) requested = -1;
      sample();
    }
    // One frame in flight. A late inference must never cover a newly selected moment.
    function receive({ data }: MessageEvent<PoseResult>) {
      if (stopped) return;
      clearTimeout(timeout);
      if (data.state === "failed") return fail();
      if (data.state === "ready") {
        ready = true;
        play();
        return;
      }
      if (data.state !== "pose") return;
      busy = false;
      if (
        inFlight === revision &&
        !video.seeking &&
        (!video.paused || Math.abs(requested - video.currentTime * 1000) < 2)
      ) {
        const next = trackFrame(
          previous,
          data.pose,
          requested,
          video.paused ? 0 : video.playbackRate,
        );
        if (next && !next.held && data.pose) {
          const dt = previous ? requested - previous.time : 0;
          fit = fitSwing(next.pose, aspect, fit, dt);
          stroke =
            sentClub && showClub()
              ? traceClub(
                  data.pose,
                  fit,
                  aspect,
                  data.shaft ?? null,
                  requested,
                  stroke?.tips ?? [],
                )
              : null;
        } else {
          if (!next) fit = undefined;
          stroke = null;
        }
        figure = trackFigure(
          figure,
          next && !next.held && fit ? fit : null,
          requested,
          video.paused ? 0 : video.playbackRate,
          nearbyDirection(requested),
        );
        if (figure && figure.time === requested)
          facing = { time: requested, direction: orientation(figure.world) };
        else if (!nearbyDirection(requested)) facing = null;
        previous = next;
        const measurements =
          data.pose && showPicture()
            ? jointAngles(data.pose.screen, aspect)
            : null;
        const plot = showAngles()
          ? recordKnees(requested, video.duration * 1000, measurements)
          : null;
        if (!plot) recordKnees = kneePlot();
        setFrame(
          next && fit
            ? {
                state: "tracked",
                time: requested,
                figure,
                figureHeld: !!figure && figure.time !== requested,
                pose: {
                  ...next.pose,
                  screen: data.pose?.screen ?? next.pose.screen,
                  world: fit.world,
                },
                picture: video.paused ? null : picture,
                stroke: next.held ? null : stroke,
                measurements,
                plot,
                held: next.held,
                transition: Math.min(65, next.transition * 0.72),
              }
            : { state: "missing" },
        );
      }
      if (video.paused || inFlight !== revision) sample();
    }
    // Start outside the mounting effect to allow immediate close and StrictMode cleanup.
    const setup = requestAnimationFrame(() => {
      if (!ctx || !window.Worker || !window.OffscreenCanvas) {
        setFrame({ state: "unsupported" });
        return;
      }
      setFrame({ state: "loading" });
      try {
        worker = new Worker(new URL("./pose-worker.ts", import.meta.url), {
          type: "module",
        });
        worker.onerror = fail;
        worker.onmessage = receive;
        timeout = window.setTimeout(fail, 45000);
      } catch {
        fail();
      }
    });
    video.addEventListener("play", play);
    video.addEventListener("seeking", invalidate);
    video.addEventListener("seeked", moved);
    video.addEventListener("pause", paused);
    refresh.current = () => {
      if (video.paused) sample();
      if (!showClub()) stroke = null;
    };
    return () => {
      video.removeEventListener("play", play);
      video.removeEventListener("seeking", invalidate);
      video.removeEventListener("seeked", moved);
      video.removeEventListener("pause", paused);
      refresh.current = null;
      stop();
    };
  }, [ref, enabled, attempt]);
  useEffect(() => {
    refresh.current?.();
  }, [trail]);
  return { frame, reset: () => setFrame({ state: "loading" }) };
}
