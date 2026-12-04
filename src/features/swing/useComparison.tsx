import { useMemo, useState } from "react";
import { Columns2, Layers2 } from "lucide-react";
import { matchSwings } from "../../domain/golf/swingSequence";
import { usePosePass } from "./posePass";
import { points, type SwingClip } from "./points";
import "./comparison.css";

export function useComparison(
  a: SwingClip,
  b: SwingClip | null,
  aspect: number,
  jump: (ms: number) => void,
) {
  const pass = usePosePass();
  const [overlay, show] = useState(false);
  const [mix, change] = useState(48);
  const [peek, hold] = useState(false);
  const { state } = pass;
  const match = useMemo(
    () =>
      state.status === "ready" && state.second
        ? matchSwings(state.first, state.second)
        : null,
    [state],
  );
  const gap = match?.largest;
  const enabled = !!b && overlay;
  const first = match?.first,
    second = match?.second;
  const style =
    enabled && match && first && second
      ? {
          left: first.x * 100 + "%",
          top: first.y * 100 + "%",
          width: (100 * second.aspect * match.scale) / first.aspect + "%",
          height: 100 * match.scale + "%",
          transform:
            "translate(" + -second.x * 100 + "%," + -second.y * 100 + "%)",
        }
      : undefined;
  const stop = () => {
    hold(false);
    show(false);
    pass.reset();
  };
  return {
    enabled,
    stop,
    secondOpacity: enabled ? (peek ? 1 : mix / 100) : undefined,
    firstOpacity: enabled && peek ? 0 : undefined,
    frameStyle:
      enabled && match
        ? { aspectRatio: aspect, width: "min(100%, " + aspect * 100 + "cqh)" }
        : undefined,
    style,
    tools: b && (
      <div className="swing-blend">
        <button
          type="button"
          aria-pressed={enabled}
          onClick={() => {
            hold(false);
            show(!overlay);
          }}
        >
          {enabled ? <Columns2 size={16} /> : <Layers2 size={16} />}
          {enabled ? "Split" : "Overlay"}
        </button>
        {enabled && (
          <>
            <input
              type="range"
              min="0"
              max="100"
              aria-label="Swing B opacity"
              aria-valuetext={mix + "%"}
              value={mix}
              onChange={(e) => change(e.target.valueAsNumber)}
            />
            <button
              type="button"
              className="blend-hold"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                hold(true);
              }}
              onLostPointerCapture={() => hold(false)}
              onPointerUp={() => hold(false)}
              onPointerCancel={() => hold(false)}
              onBlur={() => hold(false)}
              onKeyDown={(e) => {
                if (e.key === " " || e.key === "Enter") hold(true);
              }}
              onKeyUp={() => hold(false)}
            >
              Hold for B
            </button>
          </>
        )}
        {state.status === "idle" && (
          <button
            type="button"
            onClick={() => {
              show(true);
              void pass.run(a, b);
            }}
          >
            Match setup
          </button>
        )}
        {state.status === "running" && (
          <button type="button" onClick={pass.reset}>
            Cancel · {state.progress}%
          </button>
        )}
        {state.status === "ready" && match && (
          <button type="button" onClick={pass.reset}>
            Reset fit
          </button>
        )}
        {((state.status === "ready" && !match) ||
          state.status === "failed") && (
          <button type="button" onClick={() => void pass.run(a, b)}>
            No match · Retry
          </button>
        )}
        {match && (
          <div className="blend-result">
            {gap ? (
              <button type="button" onClick={() => jump(a.marks[gap.key])}>
                Largest visible change · {gap.part} at{" "}
                {points[gap.key].name.toLowerCase()}
              </button>
            ) : (
              <span>
                {match.compared === 3
                  ? "No clear difference at the four marks"
                  : "Setup matched · Some positions unclear"}
              </span>
            )}
            <small>2D estimate · Same camera angle only</small>
          </div>
        )}
      </div>
    ),
  };
}
