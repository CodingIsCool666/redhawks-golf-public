import { useEffect, useRef, useState } from "react";
import { referencePosition, type SwingMarks } from "../../domain/golf/swing";
import type { ProFilm, SwingAngle } from "./points";
import type { usePlayback } from "./Playback";

export function ProVideo({
  film,
  angle,
  marks,
  controls,
  retry,
}: {
  film: ProFilm;
  angle: SwingAngle;
  marks: SwingMarks;
  controls: ReturnType<typeof usePlayback>;
  retry: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [stepOnly, setStepOnly] = useState(false);
  const lastSeek = useRef<number | null>(null);
  const { time, rate, waiting } = referencePosition(controls.time, marks, film);
  const speed = controls.playing ? rate * controls.speed : 0;

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    // Read the small, same-origin public edit once. A blob lets the video
    // decoder make byte-range requests offline, even in Safari.
    const abort = new AbortController();
    let url: string | undefined;
    const timeout = window.setTimeout(() => {
      abort.abort();
      setState("failed");
    }, 12000);
    element.onloadeddata = () => {
      clearTimeout(timeout);
      setState("ready");
    };
    element.onerror = () => {
      clearTimeout(timeout);
      setState("failed");
    };
    void fetch(film.src, { signal: abort.signal, mode: "same-origin" })
      .then((response) => {
        if (!response.ok) throw new Error("Reference unavailable");
        return response.blob();
      })
      .then((blob) => {
        if (abort.signal.aborted) return;
        url = URL.createObjectURL(blob);
        element.src = url;
      })
      .catch(() => {
        clearTimeout(timeout);
        if (!abort.signal.aborted) setState("failed");
      });
    return () => {
      clearTimeout(timeout);
      abort.abort();
      element.onloadeddata = element.onerror = null;
      element.pause();
      element.removeAttribute("src");
      element.load();
      if (url) URL.revokeObjectURL(url);
    };
  }, [film]);

  // Run the second decoder at the current phase's speed. Some phones
  // restrict parallel playback or very low rates. In that case use the
  // first video's clock to advance the reference frame by frame.
  const advance = !stepOnly && speed >= 0.25 && speed <= 4;
  useEffect(() => {
    const element = video.current;
    if (!element || state !== "ready") return;
    if (!advance) {
      element.pause();
      return;
    }
    let active = true;
    try {
      element.playbackRate = speed;
      if (element.paused)
        void element.play().catch(() => {
          if (active) setStepOnly(true);
        });
    } catch {
      // A browser may reject an otherwise valid playback rate.
      queueMicrotask(() => {
        if (active) setStepOnly(true);
      });
    }
    return () => {
      active = false;
    };
  }, [speed, advance, state]);

  function align() {
    const element = video.current;
    if (!element || state !== "ready" || element.seeking) return;
    const drift = Math.abs(element.currentTime * 1000 - time);
    if (drift <= (advance ? 50 : 0.5)) {
      lastSeek.current = null;
    } else if (time !== lastSeek.current) {
      lastSeek.current = time;
      element.currentTime = time / 1000;
    }
  }
  useEffect(align, [state, time, advance]);

  return (
    <div className="swing-shot">
      <video
        ref={video}
        muted
        playsInline
        preload="auto"
        disablePictureInPicture
        disableRemotePlayback
        aria-label={
          film.credit.player +
          (angle === "faceOn" ? " face-on" : " down the line")
        }
        onSeeked={align}
      />
      {state === "loading" && <span role="status">Loading pro swing…</span>}
      {state === "failed" && (
        <div className="swing-pro-error">
          <p role="status">Pro video unavailable</p>
          <button onClick={retry}>Retry pro video</button>
        </div>
      )}
      {state === "ready" && waiting && <span>Starts at Top</span>}
      {state === "ready" && time === film.duration - 1 && <span>Finish</span>}
    </div>
  );
}

export function ReferenceCredit({
  reference,
  clip = false,
}: {
  reference: ProFilm["credit"];
  clip?: boolean;
}) {
  return (
    <p className="swing-credit">
      {reference.player} ·{" "}
      <a href={reference.source} target="_blank" rel="noopener noreferrer">
        {reference.author}
      </a>
      {clip
        ? ", edited for framing, sound and speed · "
        : ", cropped stills · "}
      <a href={reference.licenseUrl} target="_blank" rel="noopener noreferrer">
        {reference.license}
      </a>
    </p>
  );
}
