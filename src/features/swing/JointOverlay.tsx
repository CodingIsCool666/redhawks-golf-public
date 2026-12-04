import { useLayoutEffect, useRef } from "react";
import {
  connections,
  jointNames,
  type Pose,
} from "../../domain/golf/swingJoints";
import { gripCenter, midpoint } from "../../domain/golf/swingFit";
import { jointAngles } from "../../domain/golf/jointAngles";
import { roundedTrace, type Stroke } from "../../domain/golf/swingTrace";

function MatchedPicture({ source }: { source: HTMLCanvasElement }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (source.width && source.height)
      ref.current?.getContext("2d")?.drawImage(source, 0, 0);
  }, [source]);
  return (
    <canvas
      ref={ref}
      width={source.width}
      height={source.height}
      aria-hidden="true"
    />
  );
}

type OverlayProps = {
  aspect: number;
  pose: Pose;
  picture: HTMLCanvasElement | null;
  angles: boolean;
  measurements: ReturnType<typeof jointAngles> | null;
  stroke: Stroke | null;
};
export function JointOverlay({
  aspect,
  pose,
  picture,
  angles,
  measurements,
  stroke,
}: OverlayProps) {
  const w = 400 * aspect;
  const { hips, shoulders, knees, tilt, torso } =
    measurements ?? jointAngles(pose, aspect);
  const hand = gripCenter(pose);
  const head = midpoint(pose, "Ear");
  const side = (x: number) => (x < w / 2 ? -1 : 1);
  const mark = (x: number, y: number, direction: number) => ({
    left: `clamp(22px, ${(100 * x) / w}% + ${direction * 32}px, 100% - 22px)`,
    top: `${y / 4}%`,
  });
  const shaft = stroke?.shaft;
  const tips = stroke?.tips ?? [];
  return (
    <div
      className="swing-picture joint-overlay"
      style={{
        aspectRatio: aspect,
        width: "min(100%, " + aspect * 100 + "cqh)",
      }}
    >
      {picture && <MatchedPicture source={picture} />}
      <svg
        viewBox={`0 0 ${w} 400`}
        role="img"
        aria-label="Estimated joints in the camera view. Gold on the left side of the body and white on the right."
      >
        {shaft && (
          <>
            {tips.length > 2 && (
              <polyline
                className="joint-trace"
                points={roundedTrace(
                  tips.map((t) => ({ x: t.x * w, y: t.y * 400, z: 0 })),
                )
                  .map((p) => p.x + "," + p.y)
                  .join(" ")}
              />
            )}
            <line
              className="joint-shaft"
              x1={hand.x * w}
              y1={hand.y * 400}
              x2={shaft.tip.x * w}
              y2={shaft.tip.y * 400}
            />
            {!shaft.clipped && (
              <circle
                className="joint-tip"
                cx={shaft.tip.x * w}
                cy={shaft.tip.y * 400}
                r="3"
              />
            )}
          </>
        )}
        {angles && tilt !== null && (
          <line
            x1={hips.x}
            y1={hips.y}
            x2={hips.x}
            y2={hips.y - torso * 0.8}
            strokeDasharray="2 4"
            opacity=".8"
          />
        )}
        <line
          x1={shoulders.x}
          y1={shoulders.y}
          x2={hips.x}
          y2={hips.y}
          className="joint-axis"
        />
        <circle
          cx={head.x * w}
          cy={head.y * 400}
          r={Math.max(7, Math.min(28, torso * 0.26))}
          className="joint-head"
          data-joint="head"
        />
        {connections.map(([from, to]) => {
          const a = pose[from],
            b = pose[to];
          if (
            Math.min(a.visibility, b.visibility) < 0.36 ||
            (from.endsWith("Shoulder") && to.endsWith("Hip"))
          )
            return null;
          return (
            <line
              key={from + to}
              x1={a.x * w}
              y1={a.y * 400}
              x2={b.x * w}
              y2={b.y * 400}
              className={
                from.startsWith("left") !== to.startsWith("left")
                  ? "joint-axis"
                  : from.startsWith("left")
                    ? "joint-left"
                    : "joint-right"
              }
            />
          );
        })}
        {angles &&
          knees.map((k) => (
            <path
              key={k.side}
              className={"joint-arc joint-" + k.side}
              d={k.path}
            />
          ))}
        {jointNames.map((key) => {
          const p = pose[key];
          if (p.visibility < 0.36 || /Heel|Ear|Hand|nose/.test(key))
            return null;
          return (
            <circle
              key={key}
              data-joint={key}
              className={key.startsWith("left") ? "joint-left" : "joint-right"}
              cx={p.x * w}
              cy={p.y * 400}
              r={Math.min(3.8, Math.max(2.2, torso * 0.045))}
            />
          );
        })}
        <circle cx={hips.x} cy={hips.y} r={2.9} className="joint-center" />
      </svg>
      {angles &&
        knees.map((k) => {
          const other = knees.find((n) => n !== k);
          return (
            <span
              key={k.side}
              className={"joint-label joint-" + k.side}
              aria-label={k.side + " knee " + k.angle + " degrees"}
              role="img"
              style={mark(
                k.x,
                k.y,
                other ? (k.x < other.x ? -1 : 1) : side(k.x),
              )}
            >
              {k.angle}°
            </span>
          );
        })}
      {angles && tilt !== null && (
        <span
          className="joint-label joint-tilt"
          aria-label={"Torso tilt " + tilt + " degrees from vertical"}
          role="img"
          style={mark(
            (shoulders.x + hips.x) / 2,
            hips.y - torso * 0.32,
            hand.x * w < hips.x ? 1.6 : -1.6,
          )}
        >
          Tilt {tilt}°
        </span>
      )}
    </div>
  );
}
