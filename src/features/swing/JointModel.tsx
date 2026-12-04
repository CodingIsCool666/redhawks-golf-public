import { useLayoutEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { interpolatePose, type Pose } from "../../domain/golf/swingJoints";
import { createFigure } from "./figure";
import { midpoint } from "../../domain/golf/swingFit";
import {
  interpolateClub,
  type ClubDrawing,
} from "../../domain/golf/swingTrace";

type ModelProps = {
  pose: Pose | null;
  seeking: boolean;
  unclear: boolean;
  drawing: ClubDrawing | null;
  trail: boolean;
  transition: number;
  lines: boolean;
  side: boolean;
  onLines: () => void;
};

export function JointModel({
  pose,
  seeking,
  unclear,
  transition,
  lines,
  side,
  onLines,
  drawing,
  trail,
}: ModelProps) {
  const [turn, setTurn] = useState(0);
  const [overhead, setOverhead] = useState(false);
  const ref = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<ReturnType<typeof createFigure>>(null);
  const displayed = useRef<Pose | null>(null);
  const animation = useRef<{
    from: Pose;
    to: Pose;
    fromClub: ClubDrawing | null;
    toClub: ClubDrawing | null;
    start: number;
    duration: number;
  } | null>(null);
  const pending = useRef(0);
  const view = useRef({ turn, overhead, lines, trail, side });
  const shaft = useRef<ClubDrawing | null>(null);
  function draw() {
    const camera = view.current;
    if (displayed.current) {
      renderer.current?.draw(
        displayed.current,
        camera.turn,
        camera.overhead,
        camera.lines,
        camera.trail,
        shaft.current,
        camera.side,
      );
    }
  }
  const drag = useRef<{ id: number; start: number; angle: number } | null>(
    null,
  );
  const [failed, setFailed] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    renderer.current = createFigure(el);
    const lost = () => setFailed(true);
    if (!renderer.current) lost();
    el.addEventListener("webglcontextlost", lost);
    const resize = new ResizeObserver(draw);
    resize.observe(el);
    return () => {
      resize.disconnect();
      cancelAnimationFrame(pending.current);
      pending.current = 0;
      animation.current = null;
      displayed.current = null;
      el.removeEventListener("webglcontextlost", lost);
      renderer.current?.dispose();
      renderer.current = null;
    };
  }, []);
  useLayoutEffect(() => {
    view.current = { turn, overhead, lines, trail, side };
    draw();
  }, [turn, overhead, lines, trail, side]);
  useLayoutEffect(() => {
    // Scrubbing invalidates the estimate, not the selected 3D surface.
    // Finish no old animation while the decoder catches up. The previous
    // mesh stays visible only during the explicitly labeled seek.
    if (seeking) {
      cancelAnimationFrame(pending.current);
      pending.current = 0;
      animation.current = null;
      return;
    }
    const now = performance.now();
    function at(time: number) {
      const motion = animation.current;
      if (!motion) return displayed.current;
      const t = (time - motion.start) / motion.duration;
      const body = interpolatePose(motion.from, motion.to, t);
      shaft.current = interpolateClub(
        motion.fromClub,
        motion.toClub,
        midpoint(body, "Hand"),
        t,
      );
      return body;
    }
    const from = at(now);
    if (!from || !pose || !transition) {
      cancelAnimationFrame(pending.current);
      pending.current = 0;
      animation.current = null;
      displayed.current = pose;
      shaft.current = drawing;
      draw();
      return;
    }
    // Keep one display callback alive even if several detections arrive
    // before the next paint. Pausing or seeking cancels the transition.
    animation.current = {
      from,
      to: pose,
      fromClub: shaft.current,
      toClub: drawing,
      start: now,
      duration: transition,
    };
    if (pending.current) return;
    function paint() {
      pending.current = 0;
      displayed.current = at(performance.now());
      draw();
      if (displayed.current !== animation.current?.to)
        pending.current = requestAnimationFrame(paint);
      else animation.current = null;
    }
    pending.current = requestAnimationFrame(paint);
  }, [pose, transition, drawing, seeking]);
  return (
    <div
      className="joint-model"
      data-side={side}
      data-empty={!pose}
      aria-busy={seeking}
    >
      <span>
        {failed
          ? "3D is unavailable here. Choose Joints to see your swing."
          : overhead || turn !== 0
            ? overhead
              ? "Overhead"
              : `${turn}°`
            : trail
              ? "Camera view · 2D club"
              : "Camera view"}
      </span>
      <canvas
        ref={ref}
        role="img"
        aria-label={
          lines
            ? "Estimated full-body golfer with shoulder and hip guides"
            : "Estimated full-body golfer"
        }
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { id: e.pointerId, start: e.clientX, angle: turn };
        }}
        onPointerMove={(e) => {
          const held = drag.current;
          if (held?.id === e.pointerId) {
            const delta =
              (300 * (held.start - e.clientX)) / e.currentTarget.clientWidth;
            setTurn(
              ((((Math.round(held.angle + delta) + 180) % 360) + 360) % 360) -
                180,
            );
          }
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
      />
      {unclear && !failed && (
        <div className="joint-unclear" role="status">
          3D pose unclear
        </div>
      )}
      <div className="joint-orbit">
        <button
          aria-label="Reset view"
          onClick={() => {
            setTurn(0);
            setOverhead(false);
          }}
        >
          <RotateCcw size={17} />
        </button>
        <input
          type="range"
          min="-180"
          max="180"
          value={turn}
          aria-label="Rotate 3D view"
          aria-valuetext={turn + " degrees"}
          onChange={(e) => setTurn(e.target.valueAsNumber)}
        />
        <button aria-pressed={lines} onClick={onLines}>
          Lines
        </button>
        <button aria-pressed={overhead} onClick={() => setOverhead(!overhead)}>
          Overhead
        </button>
      </div>
    </div>
  );
}
