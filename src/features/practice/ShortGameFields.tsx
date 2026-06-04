import { ChevronDown } from "lucide-react";
import { useId } from "react";
import type { ReactNode } from "react";
import type { ShortGameObservation } from "../../domain/golf/round";

export function ShortGameFields({
  hole,
  observation,
  open,
  onToggle,
  children,
}: {
  hole: number;
  observation: ShortGameObservation | undefined;
  open?: boolean;
  onToggle?: (open: boolean) => void;
  children?: ReactNode;
}) {
  const hint = useId();
  return (
    <details
      className="quick-stats short-game-entry"
      open={open}
      onToggle={(event) => onToggle?.(event.currentTarget.open)}
      onInvalid={(event) => {
        event.currentTarget.open = true;
      }}
    >
      <summary>
        Short-game stats <span>Optional</span>
        <ChevronDown size={17} aria-hidden="true" />
      </summary>
      {children}
      <div className="short-game-fields" key={hole}>
        <label>
          <span id={hint + "-recovery-label"}>Up-and-down</span>
          <select
            name="upAndDown"
            aria-labelledby={hint + "-recovery-label"}
            aria-describedby={hint + "-recovery"}
            defaultValue={
              observation?.upAndDown == null
                ? "unrecorded"
                : observation.upAndDown
                  ? "made"
                  : "missed"
            }
          >
            <option value="unrecorded">Unrecorded</option>
            <option value="made">Made</option>
            <option value="missed">Missed</option>
          </select>
          <span className="entry-hint" id={hint + "-recovery"}>
            Hole out in 2 or fewer strokes from a recovery shot near the green.
          </span>
        </label>
        <label>
          <span id={hint + "-proximity-label"}>100-yard proximity (ft)</span>
          <input
            type="number"
            name="proximityFeet"
            min={0}
            max={999}
            inputMode="numeric"
            aria-labelledby={hint + "-proximity-label"}
            aria-describedby={hint + "-proximity"}
            defaultValue={observation?.proximityFeet ?? ""}
          />
          <span className="entry-hint" id={hint + "-proximity"}>
            Feet left after the first approach from 100 yards or closer. Use 0
            if holed.
          </span>
        </label>
        <label>
          <span id={hint + "-strokes-label"}>Strokes from 160 yd</span>
          <input
            type="number"
            name="strokesInside160"
            min={1}
            max={100}
            inputMode="numeric"
            aria-labelledby={hint + "-strokes-label"}
            aria-describedby={hint + "-strokes"}
            defaultValue={observation?.strokesInside160 ?? ""}
          />
          <span className="entry-hint" id={hint + "-strokes"}>
            Count from the first shot at 160 yards or closer until you hole out.
            Include that shot and any penalties afterward.
          </span>
        </label>
      </div>
    </details>
  );
}
