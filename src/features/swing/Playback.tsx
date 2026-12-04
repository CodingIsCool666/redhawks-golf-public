import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { RefObject } from "react";
import { LoopPicker } from "./LoopPicker";
import {
  seconds,
  adjacentFrame,
  movieClock,
  type LoopRange,
} from "../../domain/golf/swingFrames";
import type { SwingMarks } from "../../domain/golf/swing";
import "./transport.css";
import { fileIssue, unreadable } from "./motion";

export { seconds };

export function Film({
  file,
  videoRef,
  label,
  ready,
  fail,
  onPause,
  onSeeked,
}: {
  file: File;
  videoRef: RefObject<HTMLVideoElement | null>;
  label: string;
  ready: (length: number) => void;
  fail: (message: string) => void;
  onPause?: () => void;
  onSeeked?: () => void;
}) {
  const report = useEffectEvent(fail);
  const opened = useEffectEvent(ready);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let url: string | null = null;
    let disposed = false;
    const cancel = () => {
      disposed = true;
      clearTimeout(timeout);
      video.onloadeddata = video.ondurationchange = null;
      video.onerror = null;
      video.pause();
      video.removeAttribute("src");
      video.load();
      if (url) URL.revokeObjectURL(url);
      url = null;
    };
    function reject(message: string) {
      if (disposed) return;
      cancel();
      report(message);
    }
    const timeout = window.setTimeout(
      () => reject("Video took too long to open. Try a shorter clip."),
      12000,
    );
    void fileIssue(file)
      .then((issue) => {
        if (disposed) return;
        if (issue) return reject(issue);
        video.onloadeddata = () => {
          video.onloadeddata = null;
          // A streaming WebM recorder can omit the duration. Ask this
          // local decoder to find the end, keeping the open timeout active.
          if (video.duration === Infinity && !file.name) {
            video.ondurationchange = () => {
              if (!Number.isFinite(video.duration)) return;
              video.ondurationchange = null;
              video.currentTime = 0;
              openVideo();
            };
            video.currentTime = 31;
          } else openVideo();
        };
        function openVideo() {
          if (!video || disposed) return;
          clearTimeout(timeout);
          const duration = Math.floor(video.duration * 1000);
          if (!video.videoWidth || !Number.isFinite(duration))
            return reject(unreadable);
          if (duration < 400 || duration > 30000)
            return reject("Choose one swing between 0.4 and 30 seconds long.");
          opened(duration);
        }
        video.onerror = () => reject(unreadable);
        url = URL.createObjectURL(file);
        video.src = url;
      })
      .catch(() => reject(unreadable));
    return cancel;
  }, [file, videoRef]);
  return (
    <video
      ref={videoRef}
      aria-label={label}
      muted
      playsInline
      preload="auto"
      disablePictureInPicture
      disableRemotePlayback
      onPause={onPause}
      onSeeked={onSeeked}
    />
  );
}

function playhead(video: HTMLVideoElement) {
  return Math.min(
    Math.round(video.currentTime * 1000),
    Math.floor(video.duration * 1000) - 1,
  );
}

export function usePlayback(file: File, initial: number, initialSlow = true) {
  const ref = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(initial);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(initialSlow ? 0.25 : 1);
  const [loop, setLoop] = useState<LoopRange | null>(null);
  const frames = useRef<number[] | null>(null);
  const [lastFrame, setLastFrame] = useState<number | null>(null);
  const stepMs = useRef(1000 / 30);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    let stopped = false,
      callback = 0,
      prev = -1;
    const observed: number[] = [];
    function capture(_: number, info: VideoFrameCallbackMetadata) {
      if (stopped || !video || frames.current) return;
      const delta = (info.mediaTime - prev) * 1000;
      if (!video.seeking && prev >= 0 && delta >= 3 && delta <= 100) {
        observed.push(delta);
        if (observed.length > 48) observed.shift();
        stepMs.current =
          Number(
            [...observed]
              .sort((a, b) => a - b)
              .at(Math.floor(observed.length * 0.2))
              ?.toFixed(3),
          ) || 1000 / 30;
      }
      prev = video.seeking ? -1 : info.mediaTime;
      callback = video.requestVideoFrameCallback(capture);
    }
    const load = () => {
      void movieClock(file, Math.floor(video.duration * 1000))
        .then((clock) => {
          if (!stopped) {
            frames.current = clock;
            setLastFrame(clock?.at(-1) ?? null);
          }
        })
        .catch(() => {
          /* Some local files support playback only. Keep the decoded clock. */
        });
    };
    if (video.readyState) load();
    else video.addEventListener("loadedmetadata", load);
    if (typeof video.requestVideoFrameCallback === "function")
      callback = video.requestVideoFrameCallback(capture);
    return () => {
      stopped = true;
      video.removeEventListener("loadedmetadata", load);
      if (callback) video.cancelVideoFrameCallback(callback);
      frames.current = null;
    };
  }, [file]);
  const [error, setError] = useState(false);

  function seek(ms: number) {
    const video = ref.current;
    if (!video) return;
    video.pause();
    if (loop && (ms < loop.from || ms >= loop.to)) setLoop(null);
    setPlaying(false);
    setError(false);
    video.currentTime = ms / 1000;
    setTime(ms);
  }
  function step(delta: -1 | 1) {
    if (ref.current)
      seek(
        adjacentFrame(
          time,
          delta,
          Math.floor(ref.current.duration * 1000),
          frames.current,
          stepMs.current,
        ),
      );
  }
  function play(video: HTMLVideoElement, rate: number) {
    try {
      video.playbackRate = rate;
    } catch {
      setError(true);
      return;
    }
    void video
      .play()
      .then(() => setPlaying(!video.paused))
      .catch((cause: unknown) => {
        if (cause instanceof DOMException && cause.name === "AbortError")
          return;
        if (video.isConnected && !video.error) setError(true);
        setPlaying(false);
      });
  }
  function toggle() {
    const video = ref.current;
    if (!video) return;
    if (!video.paused) {
      video.pause();
      setTime(playhead(video));
      return;
    }
    if (
      video.ended ||
      video.currentTime >= video.duration - 0.005 ||
      (loop && (time < loop.from || time >= loop.to))
    ) {
      video.currentTime = (loop?.from ?? 0) / 1000;
      setTime(loop?.from ?? 0);
    }
    setError(false);
    play(video, speed);
  }
  function changeSpeed(rate: number) {
    try {
      if (ref.current) ref.current.playbackRate = rate;
      setSpeed(rate);
      setError(false);
    } catch {
      setError(true);
    }
  }
  function cue(range: LoopRange, autoPlay = false, position = range.from) {
    const video = ref.current;
    if (!video) return;
    setLoop(range);
    video.currentTime = position / 1000;
    setTime(position);
    if (autoPlay) {
      setSpeed(0.5);
      play(video, 0.5);
    }
  }
  function repeat(range: LoopRange | null) {
    const video = ref.current;
    if (!video) return;
    setLoop(range);
    if (!range) return;
    if (range.impact) setSpeed(0.25);
    setError(false);
    video.currentTime = range.from / 1000;
    setTime(range.from);
    play(video, range.impact ? 0.25 : speed);
  }
  useEffect(() => {
    if (!playing) return;
    let frame: number;
    const update = () => {
      const video = ref.current;
      if (!video || video.paused) return;
      if (loop && !video.seeking && playhead(video) >= loop.to) {
        video.currentTime = loop.from / 1000;
        setTime(loop.from);
      } else setTime(playhead(video));
      frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [playing, loop]);
  return {
    ref,
    time,
    playing,
    speed,
    loop,
    step,
    frameStarts: () => frames.current,
    lastFrame,
    repeat,
    cue,
    error,
    seek,
    toggle,
    changeSpeed,
    pause: () => {
      setPlaying(false);
      const video = ref.current;
      if (video?.ended) {
        if (loop) {
          cue(loop);
          play(video, speed);
        } else setTime(playhead(video));
      }
    },
  };
}

export { PictureToggle } from "./PictureControl";
export function Transport({
  controls,
  duration,
  motion,
  knees,
  marks,
  onPlay,
  checkpoints,
  detectedRange,
}: {
  detectedRange?: LoopRange | undefined;
  checkpoints?: SwingMarks;
  controls: ReturnType<typeof usePlayback>;
  duration: number;
  motion: number[];
  knees?: { left: string; right: string } | null | undefined;
  marks: number[];
  onPlay?: () => void;
}) {
  const {
    time,
    playing,
    speed,
    step,
    loop,
    repeat,
    seek,
    changeSpeed,
    toggle,
    error,
  } = controls;
  const max = duration - 1;
  const high = Math.max(1, ...motion);
  return (
    <div className="swing-transport">
      <div
        className={
          knees || motion.length || marks.length
            ? "swing-track"
            : "swing-track swing-watch-track"
        }
      >
        <svg aria-hidden="true" viewBox="0 0 400 32" preserveAspectRatio="none">
          {knees ? (
            <g className="joint-history">
              <path stroke="white" d={knees.right} />
              <path stroke="var(--joint-hip)" d={knees.left} />
            </g>
          ) : (
            motion.map((v, i) => (
              <rect
                key={i}
                x={(400 * i) / motion.length}
                width={300 / motion.length}
                rx="1"
                y={30 - (28 * v) / high}
                height={2 + (28 * v) / high}
              />
            ))
          )}
        </svg>
        {loop && (
          <i
            className="swing-loop-region"
            style={{
              left: (loop.from / max) * 100 + "%",
              width: ((loop.to - loop.from) / max) * 100 + "%",
            }}
          />
        )}
        {marks.map((v) => (
          <span key={v} style={{ left: (100 * v) / max + "%" }} />
        ))}
        <input
          aria-label="Clip position"
          aria-valuetext={seconds(time)}
          type="range"
          min={0}
          max={max}
          step={1}
          value={Math.min(time, max)}
          onChange={(e) => seek(e.target.valueAsNumber)}
        />
      </div>
      <div className="swing-controls">
        <button
          type="button"
          aria-label={playing ? "Pause" : "Play"}
          onClick={() => {
            if (!playing) onPlay?.();
            toggle();
          }}
        >
          {playing ? <Pause /> : <Play />}
        </button>
        <button
          type="button"
          aria-label="Previous frame"
          disabled={time <= 0}
          onClick={() => step(-1)}
        >
          <ChevronLeft />
        </button>
        <output aria-live="off">{seconds(time)}</output>
        <button
          type="button"
          aria-label="Next frame"
          disabled={time >= (controls.lastFrame ?? max)}
          onClick={() => step(1)}
        >
          <ChevronRight />
        </button>
        <LoopPicker
          duration={duration}
          time={time}
          loop={loop}
          marks={checkpoints}
          detectedRange={detectedRange}
          pause={() => {
            if (playing) toggle();
          }}
          apply={(range) => {
            if (range) onPlay?.();
            repeat(range);
          }}
        />
        <label className="swing-rate">
          <span aria-hidden="true">
            {speed === 0.25 ? "¼" : speed === 0.5 ? "½" : speed}×
          </span>
          <select
            aria-label="Playback speed"
            value={speed}
            onChange={(e) => changeSpeed(Number(e.target.value))}
          >
            <option value={0.1}>0.1×</option>
            <option value={0.25}>¼×</option>
            <option value={0.5}>½×</option>
            <option value={1}>1×</option>
          </select>
        </label>
      </div>
      {error && (
        <p role="alert">Playback paused. Scrub the timeline or try 1× speed.</p>
      )}
    </div>
  );
}
