import type { SwingMarks } from "./swing";
import type { LoopRange } from "./swingFrames";
import { analyzeMotion, type MotionSample } from "./swingMotion";

// Include setup and the rising finish. This is a playback selection only.
// The original playhead, manual marks and comparison all keep file time.
export function swingWindow(marks: SwingMarks, duration: number): LoopRange {
  const down = marks.impact - marks.top;
  const lead = Math.round(Math.min(450, Math.max(230, down * 0.8)));
  const finish = Math.round(Math.min(3200, Math.max(900, down * 2.65)));
  return {
    from: Math.max(0, marks.start - lead),
    to: Math.min(duration - 1, marks.impact + finish),
  };
}

export function clearSwing(samples: MotionSample[], duration: number) {
  const { marks, missingStart } = analyzeMotion(samples, duration);
  if (!marks || missingStart) return null;
  const back = marks.top - marks.start,
    down = marks.impact - marks.top;
  // Be more conservative about taking over playback than suggesting
  // editable marks. Ignore a walk-by, partial turn or discontinuous scan.
  if (back < 380 || back > down * 5.7 || down < 145 || back < 1.35 * down)
    return null;
  let end = marks.start;
  for (const s of samples) {
    if (s.to < marks.start || s.from > marks.impact) continue;
    if (s.from - end > 155 || s.to - s.from > 155) return null;
    end = s.to;
  }
  return end >= marks.impact - 90 ? marks : null;
}

// Check periodically during one camera take. Wait for the same strike
// twice and retain the follow-through before stopping the recorder.
export function watchSwing() {
  let lastCheck = 0;
  let prior: SwingMarks | null = null;
  const samples: MotionSample[] = [];
  return (sample: MotionSample) => {
    while (
      samples.length >= 360 ||
      sample.to - (samples[0]?.from ?? sample.to) > 7000
    )
      samples.shift();
    samples.push(sample);
    const ms = sample.to;
    if (ms - lastCheck < 170 || ms < 1250) return null;
    lastCheck = ms;
    const current = clearSwing(samples, ms);
    const previous = prior;
    prior = current;
    if (
      !current ||
      !previous ||
      Math.abs(current.impact - previous.impact) > 115 ||
      Math.abs(current.top - previous.top) > 135
    )
      return null;
    const down = current.impact - current.top;
    if (
      down > 950 ||
      ms - current.impact < Math.max(950, down * 2.45) ||
      ms - current.impact > 3000
    )
      return null;
    return current;
  };
}
