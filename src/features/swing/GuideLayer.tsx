import { useRef, useState, type PointerEvent } from "react";
import {
  distance,
  placeGuide,
  type GuidePoint,
  type GuideTool,
  type SwingGuides,
} from "../../domain/golf/swingGuides";

type Placement = {
  tool: GuideTool;
  anchor: GuidePoint | null;
  label: string;
  commit: (guides: SwingGuides) => void;
  beginShaft: (club: GuidePoint) => void;
};
const clamp = (n: number) => Math.min(1, Math.max(0, n));

function point(e: PointerEvent<HTMLButtonElement>) {
  const { left, top, width, height } = e.currentTarget.getBoundingClientRect();
  return {
    x: clamp((e.clientX - left) / width),
    y: clamp((e.clientY - top) / height),
  };
}

export function GuideLayer({
  aspect,
  guides,
  placement,
}: {
  aspect: number;
  guides: SwingGuides;
  placement: Placement | null;
}) {
  const drag = useRef<{ id: number; start: GuidePoint } | null>(null);
  const [preview, setPreview] = useState<SwingGuides | null>(null);
  const [cursor, setCursor] = useState({ x: 0.5, y: 0.5 });
  const { head, shaft, vertical } = preview ?? guides;
  const anchor = placement?.anchor;
  // Use video height for both axes in SVG so circles stay round even in
  // landscape. The containing box exactly follows object-fit: contain.
  const x = (p: GuidePoint) => p.x * aspect;

  function place(end: GuidePoint, complete: boolean) {
    if (!placement) return;
    const origin = drag.current?.start;
    const start =
      anchor ??
      (origin && distance(origin, end, aspect) > 0.02 ? origin : null);
    if (placement.tool === "shaft" && !guides.shaft && !start) {
      if (complete) placement.beginShaft(end);
      return;
    }
    const next = placeGuide(guides, placement.tool, end, aspect, start);
    if (complete) placement.commit(next);
    else setPreview(next);
  }

  function stop() {
    setPreview(null);
    drag.current = null;
  }
  return (
    <div
      className="swing-picture"
      style={{
        aspectRatio: aspect,
        width: "min(100%, " + aspect * 100 + "cqh)",
      }}
    >
      {placement && (
        <button
          className="swing-draw-surface"
          aria-label={"Place " + placement.label}
          aria-describedby="swing-draw-hint"
          type="button"
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { id: e.pointerId, start: point(e) };
          }}
          onPointerMove={(e) => {
            if (e.pointerId === drag.current?.id) place(point(e), false);
          }}
          onPointerUp={(e) => {
            if (e.pointerId !== drag.current?.id) return;
            place(point(e), true);
            stop();
          }}
          onLostPointerCapture={stop}
          onPointerCancel={stop}
          onClick={(e) => {
            if (e.detail === 0) place(cursor, true);
          }}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 0.05 : 0.005;
            const dx =
              e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
            const dy =
              e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
            if (dx || dy) {
              e.preventDefault();
              setCursor({ x: clamp(cursor.x + dx), y: clamp(cursor.y + dy) });
            }
          }}
        >
          <span
            className="swing-crosshair"
            style={{ left: cursor.x * 100 + "%", top: cursor.y * 100 + "%" }}
          />
        </button>
      )}
      <svg viewBox={"0 0 " + aspect + " 1"} aria-hidden="true">
        {vertical !== null && (
          <line
            className="guide-vertical"
            x1={vertical * aspect}
            x2={vertical * aspect}
            y1="0"
            y2="1"
          />
        )}
        {head && (
          <circle
            className="guide-head"
            cx={x(head)}
            cy={head.y}
            r={head.radius}
          />
        )}
        {shaft && (
          <g className="guide-shaft">
            <line
              className="guide-extension"
              x1={x(shaft.grip)}
              y1={shaft.grip.y}
              x2={x(shaft.grip) + (x(shaft.grip) - x(shaft.club)) * 1.5}
              y2={shaft.grip.y + (shaft.grip.y - shaft.club.y) * 1.5}
            />
            <line
              x1={x(shaft.club)}
              y1={shaft.club.y}
              x2={x(shaft.grip)}
              y2={shaft.grip.y}
            />
          </g>
        )}
      </svg>
      {placement?.tool === "shaft" &&
        (shaft ? [shaft.club, shaft.grip] : anchor ? [anchor] : []).map(
          (p, i) => (
            <i
              className="swing-pin"
              key={i}
              style={{ left: p.x * 100 + "%", top: p.y * 100 + "%" }}
            />
          ),
        )}
    </div>
  );
}
