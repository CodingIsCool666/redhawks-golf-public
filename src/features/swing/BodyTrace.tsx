import {
  bodyPoint,
  type BodyPath,
  type PosePass,
} from "../../domain/golf/swingSequence";
import { midpoint } from "../../domain/golf/swingFit";

export function BodyTrace({
  pass,
  part,
  time,
}: {
  pass: PosePass;
  part: BodyPath;
  time: number;
}) {
  const { aspect, frames } = pass;
  const w = 400 * aspect;
  let path = "",
    current = "",
    last = -Infinity;
  for (const frame of frames) {
    const p = frame.pose && bodyPoint(frame.pose.screen, part);
    if (!p) {
      last = -Infinity;
      continue;
    }
    path +=
      (frame.ms - last > 135 ? "M" : "L") +
      (p.x * w).toFixed(1) +
      "," +
      (p.y * 400).toFixed(1);
    if (frame.ms <= time) current = path;
    last = frame.ms;
  }
  const start = frames[0]?.pose?.screen;
  const anchor = start && bodyPoint(start, part);
  const axis =
    part === "Shoulders" ? "Shoulder" : part === "Hips" ? "Hip" : null;
  return (
    <div
      className="swing-picture body-trace"
      style={{
        aspectRatio: aspect,
        width: "min(100%, " + aspect * 100 + "cqh)",
      }}
    >
      <svg
        viewBox={"0 0 " + w + " 400"}
        role="img"
        aria-label={part + " path · camera view"}
      >
        {start && anchor && (
          <>
            <circle
              cx={anchor.x * w}
              cy={anchor.y * 400}
              r="5"
              strokeDasharray="3 2"
            />
            {part === "Head" && (
              <circle
                cx={anchor.x * w}
                cy={anchor.y * 400}
                r={Math.max(
                  10,
                  Math.abs(midpoint(start, "Shoulder").y - anchor.y) * 260,
                )}
                strokeDasharray="4 3"
              />
            )}
            {part === "Hips" && (
              <path d={"M" + anchor.x * w + " 80V340"} strokeDasharray="4 4" />
            )}
            {axis && (
              <line
                x1={start[`left${axis}`].x * w}
                y1={start[`left${axis}`].y * 400}
                x2={start[`right${axis}`].x * w}
                y2={start[`right${axis}`].y * 400}
                strokeDasharray="4 3"
              />
            )}
          </>
        )}
        <path className="body-history" d={path} opacity=".32" />
        <path className="body-history" d={current} />
      </svg>
    </div>
  );
}
