import { Spline } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readFrames } from "./motion";
import type { MotionSample } from "../../domain/golf/swingMotion";
import {
  recordPoint,
  trailRuns,
  visibleTrail,
  type TrailPoint,
} from "../../domain/golf/clubTrail";
import type { usePlayback } from "./Playback";
import "./clubTrail.css";

export function useClubTrail() {
  const [enabled, show] = useState(true);
  const tracking = useRef(true);
  function setEnabled(next: boolean) {
    tracking.current = next;
    show(next);
  }
  const [unavailable, setUnavailable] = useState(false);
  const [points, setPoints] = useState<TrailPoint[]>([]);
  const record = useCallback(
    (p: TrailPoint) => setPoints((old) => recordPoint(old, p)),
    [],
  );
  const recorder = useCallback(
    () => (tracking.current ? record : undefined),
    [record],
  );
  function clear() {
    setPoints([]);
    setUnavailable(false);
    setEnabled(true);
  }
  return {
    enabled,
    setEnabled,
    unavailable,
    setUnavailable,
    points,
    recorder,
    clear,
  };
}

export type Trail = ReturnType<typeof useClubTrail>;

export function TrailButton({ trail }: { trail: Trail }) {
  return (
    <button
      className="swing-trail-toggle"
      type="button"
      aria-label="Clubhead trail"
      aria-pressed={trail.enabled}
      onClick={() => trail.setEnabled(!trail.enabled)}
    >
      <Spline size={17} aria-hidden="true" />
      <span>Trail</span>
    </button>
  );
}

type Player = ReturnType<typeof usePlayback>;

export function TrailFeedback({
  trail,
  aspect,
  controls,
  duration,
}: {
  trail: Trail;
  aspect: number;
  controls: Player;
  duration: number;
}) {
  if (!trail.enabled || controls.playing) return null;
  if (trail.unavailable)
    return <p role="status">This clip plays without a trail.</p>;
  if (controls.time < duration - 90 || trailRuns(trail.points, aspect).length)
    return null;
  return <p role="status">No clear trail in this clip.</p>;
}

// A new playback pass starts with fresh pixels, even after a seek.
function useTracking(
  { ref, playing }: Player,
  { recorder, unavailable, setUnavailable }: Trail,
  scanning: boolean,
  observe?: (sample: MotionSample) => void,
) {
  useEffect(() => {
    const video = ref.current;
    if (!video || !playing || unavailable || scanning) return;
    const fail = () => setUnavailable(true);
    const release = readFrames(video, fail, recorder, observe);
    if (!release) fail();
    return release ?? undefined;
  }, [ref, playing, recorder, unavailable, setUnavailable, scanning, observe]);
}

export function ClubTrail({
  controls,
  trail,
  aspect,
  scanTime = null,
  top,
  observe,
}: {
  controls: Player;
  trail: Trail;
  aspect: number;
  scanTime?: number | null;
  top?: number | undefined;
  observe?: (sample: MotionSample) => void;
}) {
  useTracking(controls, trail, scanTime !== null, observe);
  const runs = useMemo(
    () => trailRuns(trail.points, aspect),
    [trail.points, aspect],
  );
  const now = scanTime ?? controls.time;
  const { path, tip } = visibleTrail(runs, now);
  const back =
    top === undefined ? path : visibleTrail(runs, Math.min(now, top)).path;
  const down =
    top === undefined || now <= top
      ? ""
      : visibleTrail(
          runs.map((run) => run.filter((p) => p.ms >= top)),
          now,
        ).path;
  if (!path) return null;
  return (
    <div
      className="swing-club-trail"
      aria-hidden="true"
      style={{
        aspectRatio: aspect,
        width: "min(100%, " + aspect * 100 + "cqh)",
      }}
    >
      <svg viewBox="0 0 1000 1000" preserveAspectRatio="none">
        <path className="trail-edge" d={back + " " + down} />
        {back && <path className="trail-path" d={back} />}
        {down && <path className="trail-return" d={down} />}
      </svg>
      {tip && (
        <i
          style={{
            background: down ? "#61f2df" : undefined,
            left: tip.x * 100 + "%",
            top: tip.y * 100 + "%",
          }}
        />
      )}
    </div>
  );
}
