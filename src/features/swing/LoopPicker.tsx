import { swingWindow } from "../../domain/golf/swingReplay";
import { Repeat2 } from "lucide-react";
import { useRef, useState } from "react";
import {
  seconds,
  contactWindow,
  type LoopRange,
} from "../../domain/golf/swingFrames";
import type { SwingMarks } from "../../domain/golf/swing";

export function LoopPicker({
  loop,
  duration,
  time,
  marks,
  detectedRange,
  apply,
  pause,
}: {
  loop: LoopRange | null;
  duration: number;
  time: number;
  marks?: SwingMarks | undefined;
  detectedRange?: LoopRange | undefined;
  apply: (range: LoopRange | null) => void;
  pause: () => void;
}) {
  const fullSwing = marks ? swingWindow(marks, duration) : detectedRange;
  const dialog = useRef<HTMLDialogElement>(null);
  const [from, start] = useState(0);
  const [to, end] = useState(duration - 1);
  function choose(value: LoopRange | null) {
    dialog.current?.close();
    apply(value);
  }
  return (
    <>
      <button
        type="button"
        aria-label={loop ? "Stop loop" : "Loop playback"}
        aria-pressed={!!loop}
        onClick={() => {
          if (loop) return choose(null);
          pause();
          start(Math.max(0, Math.min(time, duration - 151)));
          end(duration - 1);
          dialog.current?.showModal();
        }}
      >
        <Repeat2 size={19} />
      </button>
      <dialog aria-label="Loop playback" ref={dialog} className="swing-repeat">
        <header>
          <strong>Loop playback</strong>
          <button type="button" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
        </header>
        {fullSwing && (
          <button
            type="button"
            className="repeat-impact"
            onClick={() => choose(fullSwing)}
          >
            Loop full swing
          </button>
        )}
        {marks && (
          <button
            className="repeat-impact"
            type="button"
            onClick={() =>
              choose(contactWindow(marks.delivery, marks.impact, duration))
            }
          >
            Replay impact at ¼×
          </button>
        )}
        <label>
          Start <output>{seconds(from)}</output>
          <input
            aria-label="Loop start"
            aria-valuetext={seconds(from)}
            type="range"
            min={0}
            max={to - 150}
            value={from}
            onChange={(e) => start(Math.min(e.target.valueAsNumber, to - 150))}
          />
        </label>
        <label>
          End <output>{seconds(to)}</output>
          <input
            aria-label="Loop end"
            aria-valuetext={seconds(to)}
            type="range"
            min={from + 150}
            max={duration - 1}
            value={to}
            onChange={(e) => end(Math.max(e.target.valueAsNumber, from + 150))}
          />
        </label>
        <button
          className="repeat-selection"
          type="button"
          onClick={() => choose({ from, to })}
        >
          Loop selection
        </button>
      </dialog>
    </>
  );
}
