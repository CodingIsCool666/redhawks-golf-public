import { sameVideo } from "./sameVideo";
import { ArrowRight, Repeat2, Check, Undo2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  orderedMarks,
  swingPoints,
  type SwingPoint,
} from "../../domain/golf/swing";
import {
  analyzeMotion,
  type MotionSample,
  type MotionAnalysis,
} from "../../domain/golf/swingMotion";
import { checkGrip } from "./posePass";
import { findLoop, type Capture } from "./swingCapture";
import type { LoopRange } from "../../domain/golf/swingFrames";
import { swingWindow } from "../../domain/golf/swingReplay";
import { indexMotion, refineDelivery } from "./motion";
import { Film, PictureToggle, Transport, usePlayback } from "./Playback";
import { points, type SwingClip } from "./points";
import { Viewer } from "./Viewer";
import { ClubTrail, TrailFeedback, type Trail } from "./ClubTrail";
import { useSwingGuides, type GuideProps } from "./useSwingGuides";
import { useJointReview } from "./useJointReview";

export function ClipEditor({
  firstClip,
  file,
  capture,
  original,
  second,
  cancel,
  retry,
  done,
  trail,
  ...guideProps
}: GuideProps & {
  firstClip: SwingClip | null;
  file: File;
  capture?: Capture;
  trail: Trail;
  original?: SwingClip;
  second: boolean;
  cancel: () => void;
  retry: () => void;
  done: (clip: SwingClip, replayImpact?: boolean) => void;
}) {
  const [duration, setDuration] = useState(0);
  const firstLook = !second && !original;
  const [watching, setWatching] = useState(firstLook);
  const controls = usePlayback(file, 0, !firstLook);
  const [aspect, setAspect] = useState(1);
  const drawing = useSwingGuides(guideProps, controls, aspect);
  const joints = useJointReview(controls, aspect, trail, { file, duration });
  const [replayImpact, setReplayImpact] = useState(false);
  const resumeTime = useRef(0);
  const [detectedRange, setDetectedRange] = useState<LoopRange>();
  const preview = useRef<(() => void) | undefined>(undefined);
  const scanner = useRef<AbortController | null>(null);
  const watched = useRef<MotionSample[]>([]);
  const observe = useCallback((sample: MotionSample) => {
    const last = watched.current.at(-1);
    if (last && (sample.from < last.to || sample.from - last.to > 150))
      watched.current = [];
    if (watched.current.length < 2100) watched.current.push(sample);
  }, []);
  const [issue, setIssue] = useState("");
  const [progress, setProgress] = useState<number | null>(null);

  const [motion, setMotion] = useState<number[]>([]);
  const [partial, setPartial] = useState<SwingClip | null>(null);
  const [missed, setMissed] = useState(false);
  const [marks, setMarks] = useState<number[]>([]);
  const [selected, setSelected] = useState<SwingPoint>("start");
  const [realTime, setRealTime] = useState(original?.realTime ?? true);
  const [invalidTime, setInvalidTime] = useState<number | null>(null);
  const step = marks.length;
  const point = points[swingPoints[step] ?? "impact"];
  const last = step === 3;
  const busy = duration === 0 || progress !== null;
  useEffect(
    () => () => {
      preview.current?.();
      scanner.current?.abort();
      scanner.current = null;
    },
    [],
  );

  function openSwing(range: LoopRange) {
    setDetectedRange(range);
    controls.cue(range, !!capture);
  }

  function finishAnalysis(
    result: MotionAnalysis,
    length: number,
    impact: boolean,
  ) {
    if (!result.marks) return false;
    const clip: SwingClip = {
      file,
      duration: length,
      motion: result.motion,
      marks: result.marks,
      realTime,
      estimated: true,
      deliverySource: result.parallel ? "shaft" : "approximate",
    };
    if (result.missingStart) {
      setPartial(clip);
      setMotion(result.motion);
      controls.seek(result.marks.start);
    } else done(clip, impact);
    return true;
  }
  async function startMarking(length: number, manual = false, impact = false) {
    const video = controls.ref.current;
    if (!video) return;
    preview.current?.();
    setReplayImpact(impact);
    controls.repeat(null);
    video.pause();
    resumeTime.current = controls.time;
    setWatching(false);
    if (original || manual || length < 600) {
      setMotion(original?.motion ?? motion);
      controls.seek(original?.marks.start ?? 0);
      return;
    }
    setMissed(false);
    // If the golfer already watched the whole swing with Trail, don't
    // make them sit through it twice. Partial playback needs a full pass.
    const samples = watched.current;
    const watchedAll =
      (samples[0]?.from ?? length) < 180 &&
      (samples.at(-1)?.to ?? 0) > length - 180;
    const cached = watchedAll ? analyzeMotion(samples, length) : null;
    const scan = new AbortController();
    scanner.current = scan;
    setProgress(cached?.marks ? length : 0);
    // Sampling a second time can shift the checkpoints on the same film.
    // Reuse the first analysis only for an exact copy, before manual edits.
    if (firstClip?.estimated && firstClip.file.size === file.size) {
      const duplicate = await sameVideo(firstClip.file, file, scan.signal);
      if (scanner.current !== scan || scan.signal.aborted) return;
      if (duplicate) {
        scanner.current = null;
        setProgress(null);
        done({ ...firstClip, file }, impact);
        return;
      }
    }
    const result = cached?.marks
      ? cached
      : await indexMotion(
          video,
          length,
          scan.signal,
          setProgress,
          second ? undefined : trail.recorder,
        );
    if (scanner.current !== scan) return;
    if (result.marks || result.candidate) setProgress(length);
    const checked = await checkGrip(
      { file, duration: length },
      result,
      controls.frameStarts(),
      scan.signal,
    );
    if (scanner.current !== scan) return;
    const refined = await refineDelivery(
      video,
      checked,
      controls.frameStarts(),
      scan.signal,
    );
    if (scanner.current !== scan) return;
    scanner.current = null;
    setProgress(null);
    if (!scan.signal.aborted && finishAnalysis(refined, length, impact)) return;
    setMotion(result.motion);
    if (!scan.signal.aborted) {
      setMissed(true);
      if (firstLook) setWatching(true);
    }
    controls.seek(!scan.signal.aborted && firstLook ? resumeTime.current : 0);
  }

  function leave() {
    if (watching || !firstLook) return cancel();
    scanner.current?.abort();
    scanner.current = null;
    setProgress(null);
    setMarks([]);
    setPartial(null);
    setInvalidTime(null);
    setWatching(true);
    controls.seek(resumeTime.current);
  }

  function mark() {
    const time = Math.min(duration - 1, controls.time);
    if (partial) {
      if (time >= partial.marks.top) {
        setInvalidTime(time);
        return;
      }
      done(
        { ...partial, realTime, marks: { ...partial.marks, start: time } },
        replayImpact,
      );
      return;
    }
    const previous = marks.at(-1) ?? -1;
    if (time <= previous || time >= duration - (3 - step)) {
      controls.seek(time);
      setInvalidTime(time);
      return;
    }
    setInvalidTime(null);
    const next = [...marks, time];
    const completed = orderedMarks(next, duration);
    if (completed) {
      done({
        file,
        duration,
        motion,
        realTime,
        marks: completed,
        estimated: false,
      });
      return;
    }
    setMarks(next);
    const suggested = original?.marks[swingPoints[step + 1] ?? "impact"];
    controls.seek(
      suggested !== undefined && suggested > time ? suggested : time,
    );
  }

  function saveAdjustment(clip: SwingClip) {
    const corrected = orderedMarks(
      swingPoints.map((key) =>
        key === selected ? controls.time : clip.marks[key],
      ),
      duration,
    );
    if (!corrected) {
      setInvalidTime(controls.time);
      return;
    }
    done({
      ...clip,
      marks: corrected,
      realTime,
      ...(selected === "delivery" ? { deliverySource: "manual" as const } : {}),
    });
  }

  function undo() {
    const previous = marks.at(-1);
    if (previous === undefined) return;
    setMarks(marks.slice(0, -1));
    setInvalidTime(null);
    controls.seek(previous);
  }
  if (issue)
    return (
      <section className="swing-panel swing-problem">
        <h2>Couldn’t open this clip</h2>
        <p role="alert">{issue}</p>
        {second && <p>Your first swing and its marks are still here.</p>}
        <div className="swing-actions">
          {!original && (
            <button
              className="button button-primary"
              onClick={() => {
                cancel();
                retry();
              }}
            >
              Choose another clip
            </button>
          )}
          <button className="button button-secondary" onClick={cancel}>
            Back to swing review
          </button>
        </div>
      </section>
    );
  const exitLabel = watching ? "Done" : firstLook ? "Back to video" : "Cancel";
  return (
    <Viewer
      first={watching ? "Your swing" : second ? "Swing B" : "Swing A"}
      cancelEdit={leave}
      exitLabel={exitLabel}
      drawing={watching && !busy ? drawing : undefined}
      joints={watching && !busy ? joints : undefined}
      trail={!second && duration > 0 ? trail : undefined}
    >
      <div className="swing-layout">
        <div className="swing-deck">
          <div className="swing-films">
            <div className="swing-shot">
              <Film
                file={file}
                videoRef={controls.ref}
                label={second ? "Swing B" : "Swing A"}
                ready={(length) => {
                  const video = controls.ref.current;
                  if (video) setAspect(video.videoWidth / video.videoHeight);
                  setDuration(length);
                  if (!watching) void startMarking(length);
                  else if (capture) {
                    const marks = capture.detected;
                    if (marks && marks.impact < length)
                      openSwing(swingWindow(marks, length));
                    else controls.cue({ from: 0, to: length - 1 }, true);
                  } else if (video)
                    preview.current = findLoop(video, length, openSwing);
                }}
                onPause={controls.pause}
                fail={(message) => {
                  preview.current?.();
                  scanner.current?.abort();
                  scanner.current = null;
                  setIssue(message);
                }}
              />
              {!second &&
                duration > 0 &&
                trail.enabled &&
                !drawing.open &&
                !joints.active && (
                  <ClubTrail
                    top={original?.marks.top}
                    controls={controls}
                    trail={trail}
                    aspect={aspect}
                    scanTime={progress}
                    observe={watching ? observe : undefined}
                  />
                )}
              {joints.active
                ? joints.overlay
                : !second && !busy && drawing.layer}
            </div>
            {joints.model}
            {!busy && !drawing.open && !joints.model && (
              <PictureToggle controls={controls} />
            )}
            {duration === 0 && (
              <div className="swing-scan">
                <p role="status">Opening clip…</p>
              </div>
            )}
          </div>
          {joints.feedback}
          {progress !== null && (
            <div className="swing-analyzing">
              <p role="status">
                {progress === duration
                  ? "Checking hands and shaft…"
                  : "Finding swing moments…"}
              </p>
              <progress
                aria-label="Motion scan"
                max={duration}
                value={progress}
              />
              <button type="button" onClick={() => scanner.current?.abort()}>
                Mark manually
              </button>
            </div>
          )}
          {!busy && (
            <Transport
              controls={controls}
              marks={
                original?.estimated ? Object.values(original.marks) : marks
              }
              duration={duration}
              detectedRange={watching ? detectedRange : undefined}
              motion={watching ? [] : motion}
              knees={joints.plot}
              onPlay={drawing.open ? drawing.finish : undefined}
            />
          )}
        </div>
        <div className={watching ? "swing-panel swing-watch" : "swing-panel"}>
          {watching && !busy && !drawing.open && !joints.active && (
            <TrailFeedback
              trail={trail}
              aspect={aspect}
              controls={controls}
              duration={duration}
            />
          )}
          {missed && step === 0 && !drawing.open && !joints.active && (
            <p role="status">
              Couldn’t separate all four moments.{" "}
              {firstLook
                ? "Keep watching or set them yourself."
                : "You can still mark this clip."}
            </p>
          )}
          {joints.active ? null : busy ? (
            <p>
              {progress === null
                ? "Checking this clip on your device."
                : replayImpact
                  ? "Replay will loop around impact."
                  : "Review starts at the top of your swing."}
            </p>
          ) : drawing.open ? (
            drawing.tools
          ) : watching ? (
            missed || duration < 600 ? (
              <button
                className="swing-mark-option"
                onClick={() => void startMarking(duration, true)}
              >
                Mark positions <ArrowRight aria-hidden="true" size={18} />
              </button>
            ) : (
              <div className="swing-scan-actions">
                <button
                  type="button"
                  onClick={() => void startMarking(duration)}
                >
                  Analyze swing <ArrowRight aria-hidden="true" size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => void startMarking(duration, false, true)}
                >
                  <Repeat2 aria-hidden="true" size={17} /> Impact replay
                </button>
              </div>
            )
          ) : original?.estimated ? (
            <>
              <div
                className="swing-select-moment"
                role="group"
                aria-label="Choose a moment to adjust"
              >
                {swingPoints.map((key) => (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={selected === key}
                    onClick={() => {
                      setSelected(key);
                      setInvalidTime(null);
                      controls.seek(original.marks[key]);
                    }}
                  >
                    {points[key].name}
                  </button>
                ))}
              </div>
              <p>{points[selected].mark}</p>
              {invalidTime === controls.time && (
                <p role="alert">Keep the four moments in order.</p>
              )}
              <button
                type="button"
                className="button button-primary"
                disabled={controls.playing}
                onClick={() => saveAdjustment(original)}
              >
                <Check size={17} /> Save {points[selected].name.toLowerCase()}
              </button>
            </>
          ) : (
            <>
              <div aria-live="polite" aria-atomic="true">
                <p className="swing-kicker">
                  {partial
                    ? "Only takeaway needed"
                    : "Mark " + (step + 1) + " of 4"}
                  {original?.marks[swingPoints[step] ?? "impact"] ===
                  controls.time
                    ? " · Previous mark"
                    : ""}
                </p>
                <h2>{point.name}</h2>
                <p>{point.mark}</p>
              </div>
              {invalidTime === controls.time && (
                <p role="alert">
                  {partial
                    ? "Choose a frame before the top."
                    : invalidTime <= (marks.at(-1) ?? -1)
                      ? "Move forward past the previous mark."
                      : "Leave room for the rest of the swing."}
                </p>
              )}
              <div className="swing-actions">
                {step > 0 && (
                  <button
                    className="button button-secondary"
                    onClick={undo}
                    aria-label="Redo previous mark"
                  >
                    <Undo2 size={19} />
                  </button>
                )}
                <button
                  className="button button-primary"
                  onClick={mark}
                  disabled={controls.playing}
                >
                  {controls.playing
                    ? "Pause to mark"
                    : last
                      ? "Mark impact & review"
                      : "Mark " + point.name.toLowerCase()}
                  {last ? <Check size={18} /> : <ArrowRight size={18} />}
                </button>
              </div>
              <p className="swing-fine">
                Drag the timeline or step through the frames.
              </p>
            </>
          )}
          {!busy && !watching && step === 0 && (
            <label className="swing-original">
              <input
                type="checkbox"
                checked={!realTime}
                onChange={(e) => setRealTime(!e.target.checked)}
              />
              Clip is already in slow motion
            </label>
          )}
          {!drawing.open && (
            <button type="button" className="text-link" onClick={leave}>
              {exitLabel}
            </button>
          )}
        </div>
      </div>
    </Viewer>
  );
}
