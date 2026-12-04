import { usePosePass } from "./posePass";
import { BodyTrace } from "./BodyTrace";
import {
  bodyPaths,
  figureAt,
  inSampleRange,
  prepareFigure,
  type BodyPath,
} from "../../domain/golf/swingSequence";
import type { SwingMarks } from "../../domain/golf/swing";
import { useState, useMemo } from "react";
import { PersonStanding, X } from "lucide-react";
import type { usePlayback } from "./Playback";
import { useTrackedJoints } from "./jointFrame";
import { JointModel } from "./JointModel";
import { JointOverlay } from "./JointOverlay";
import { TrailButton, type Trail } from "./ClubTrail";
import "./joints.css";

export function useJointReview(
  controls: ReturnType<typeof usePlayback>,
  aspect: number,
  trail: Trail,
  source: { file: File; duration: number; marks?: SwingMarks },
) {
  const [mode, setMode] = useState<"off" | "overlay" | "model">("off");
  const [attempt, setAttempt] = useState(0);
  const [lines, setLines] = useState(true);
  const active = mode !== "off";
  const [angles, setAngles] = useState(true);
  const [side, split] = useState(false);
  const [part, show] = useState<BodyPath>("Hands");
  const pass = usePosePass();
  const series = pass.state.status === "ready" ? pass.state.first : null;
  const prepared = useMemo(() => series && prepareFigure(series), [series]);
  const inRange = !!series && inSampleRange(series.frames, controls.time);
  const usingSeries =
    !!prepared &&
    mode === "model" &&
    prepared.some((f) => f.figure?.smooth) &&
    inRange;
  const at = usingSeries ? figureAt(prepared, controls.time) : null;
  const { frame, reset } = useTrackedJoints(
    controls.ref,
    active && !usingSeries && pass.state.status !== "running",
    attempt,
    trail.enabled,
    mode === "overlay",
    angles,
  );
  const tracked =
    frame.state === "tracked" && pass.state.status !== "running" ? frame : null;
  const stroke = trail.enabled ? (tracked?.stroke ?? null) : null;
  const pose =
    tracked && (!tracked.held || mode === "model") ? tracked.pose : null;
  const figure =
    pass.state.status !== "running" && "figure" in frame ? frame.figure : null;
  const unclear = usingSeries
    ? !at
    : mode === "model" &&
      (tracked !== null || frame.state === "missing") &&
      !figure;
  function estimateLabel() {
    if (usingSeries) return at ? "Smoothed · depth estimated" : "No estimate";
    if (frame.state === "seeking") return "Updating…";
    if (unclear) return "No estimate";
    if (tracked?.held || (mode === "model" && tracked?.figureHeld))
      return "Tracking interrupted";
    if (pose?.uncertain) return "Some joints unclear";
    if (mode === "model") return "Depth estimated";
    return angles ? "2D estimates" : "Estimated";
  }
  const close = () => {
    split(false);
    pass.reset();
    setMode("off");
    reset();
  };
  const button = (
    <button
      aria-label="Joints"
      onClick={() => {
        controls.seek(controls.time);
        setMode("overlay");
      }}
    >
      <PersonStanding size={17} />
      Joints
    </button>
  );
  const toolbar = (
    <>
      <button
        aria-pressed={mode === "overlay"}
        onClick={() => setMode("overlay")}
      >
        Joints
      </button>
      <button aria-pressed={mode === "model"} onClick={() => setMode("model")}>
        3D
      </button>
      {mode === "overlay" && (
        <button aria-pressed={angles} onClick={() => setAngles(!angles)}>
          Angles
        </button>
      )}
      <TrailButton trail={trail} />
      <button aria-label="Close joints" onClick={close}>
        <X size={18} />
      </button>
    </>
  );
  const options = (
    <div className="joint-analysis">
      {mode === "model" && (
        <button aria-pressed={side} onClick={() => split(!side)}>
          Side by side
        </button>
      )}
      {pass.state.status === "running" ? (
        <button onClick={pass.reset}>Cancel · {pass.state.progress}%</button>
      ) : series ? (
        <>
          {mode === "overlay" && (
            <select
              aria-label="Motion path"
              value={part}
              onChange={(e) => show(e.target.value as BodyPath)}
            >
              {bodyPaths.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          )}
          <button aria-pressed="true" onClick={pass.reset}>
            {mode === "model" ? "Smooth 3D" : "Paths"} · On
          </button>
          {mode === "model" && !usingSeries && <small>Live estimate</small>}
          {mode === "overlay" && !inRange && <small>Outside trace</small>}
        </>
      ) : (
        <button
          onClick={() => {
            controls.seek(controls.time);
            void pass.run({ ...source, playhead: controls.time });
          }}
        >
          {pass.state.status === "failed"
            ? "Scan unavailable · Retry"
            : mode === "model"
              ? "Smooth 3D"
              : "Trace paths"}
        </button>
      )}
    </div>
  );
  return {
    active,
    close,
    button,
    toolbar,
    plot: mode === "overlay" && angles ? tracked?.plot : null,
    overlay: active && mode === "overlay" && (
      <>
        {pose && (
          <JointOverlay
            aspect={aspect}
            pose={pose.screen}
            angles={angles}
            measurements={tracked?.measurements ?? null}
            stroke={stroke}
            picture={tracked?.picture ?? null}
          />
        )}
        {series && inRange && (
          <BodyTrace
            part={part}
            pass={series}
            time={tracked?.time ?? controls.time}
          />
        )}
      </>
    ),
    // Preserve rotation if a few frames are obscured.
    model: mode === "model" && (
      <JointModel
        side={side}
        seeking={!usingSeries && frame.state === "seeking"}
        unclear={unclear}
        pose={usingSeries ? (at?.pose ?? null) : (figure?.world ?? null)}
        drawing={
          usingSeries
            ? (at?.drawing ?? null)
            : tracked?.figureHeld
              ? null
              : (stroke?.drawing ?? null)
        }
        trail={trail.enabled}
        transition={
          !usingSeries &&
          controls.playing &&
          figure?.smooth &&
          tracked &&
          !tracked.figureHeld
            ? tracked.transition
            : 0
        }
        lines={lines}
        onLines={() => setLines(!lines)}
      />
    ),
    feedback: active && (
      <>
        {usingSeries || tracked || unclear || frame.state === "seeking" ? (
          <div className="joint-legend">
            {mode === "overlay" ? (
              <>
                <span>{angles ? "Left knee" : "Left"}</span>
                <span>{angles ? "Right knee" : "Right"}</span>
              </>
            ) : (
              lines && (
                <>
                  <span>Shoulders</span>
                  <span>Hips</span>
                </>
              )
            )}
            <small>{estimateLabel()}</small>
          </div>
        ) : (
          <div className="joint-status" role="status">
            {pass.state.status === "running"
              ? "Reading the swing on this device…"
              : frame.state === "loading"
                ? "Loading body tracking on this device…"
                : frame.state === "missing"
                  ? "Can’t see a full golfer. Try a different frame."
                  : frame.state === "unsupported"
                    ? "This browser can’t run body tracking. Video review is still available."
                    : "Tracking unavailable. Connect for the first use and try again."}
            {frame.state === "failed" && (
              <button onClick={() => setAttempt((n) => n + 1)}>
                Try again
              </button>
            )}
          </div>
        )}
        {options}
      </>
    ),
  };
}
