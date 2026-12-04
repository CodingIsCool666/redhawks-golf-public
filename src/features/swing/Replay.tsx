import { swingWindow } from "../../domain/golf/swingReplay";
import { contactWindow } from "../../domain/golf/swingFrames";
import { useEffect, useRef, useState } from "react";
import { useComparison } from "./useComparison";
import { useJointReview } from "./useJointReview";
import type { VideoRef } from "./jointFrame";
import {
  AlignVerticalJustifyCenter,
  Pencil,
  Plus,
  RotateCcw,
} from "lucide-react";
import {
  pairedTime,
  swingPoints,
  timing,
  timingDifference,
  type SwingPoint,
} from "../../domain/golf/swing";
import {
  Film,
  PictureToggle,
  seconds,
  Transport,
  usePlayback,
} from "./Playback";
import { AnglePicker } from "./AnglePicker";
import { points, proFilms, type SwingClip } from "./points";
import { ProVideo, ReferenceCredit } from "./ProVideo";
import { Viewer } from "./Viewer";
import { ClubTrail, TrailFeedback, type Trail } from "./ClubTrail";
import { useSwingGuides, type GuideProps } from "./useSwingGuides";

export type View = "solo" | "pair" | "pro";

function Partner({
  clip,
  target,
  fail,
  videoRef: ref,
  comparison,
}: {
  comparison: ReturnType<typeof useComparison>;
  clip: SwingClip;
  target: number;
  fail: (error: string) => void;
  videoRef: VideoRef;
}) {
  const requested = useRef<number | null>(null);
  function align() {
    const video = ref.current;
    // A decoder can snap to a different frame. Don't request the same
    // timestamp indefinitely in response to its own seeked event.
    if (
      video &&
      video.readyState >= 2 &&
      !video.seeking &&
      requested.current !== target
    ) {
      requested.current = target;
      video.currentTime = target / 1000;
    }
  }
  useEffect(align, [target, ref]);
  const film = (
    <Film
      videoRef={ref}
      file={clip.file}
      label="Swing B"
      ready={align}
      onSeeked={align}
      fail={fail}
    />
  );
  return (
    <div className="swing-shot" style={{ opacity: comparison.secondOpacity }}>
      <div
        className={comparison.style ? "ghost-bounds" : "partner-film"}
        style={comparison.frameStyle}
      >
        <div
          className={comparison.style ? "ghost-transform" : undefined}
          style={comparison.style}
        >
          {film}
        </div>
      </div>
    </div>
  );
}

export function Replay({
  loopOnOpen,
  a,
  b,
  angle,
  onAngle,
  guides,
  onGuides,
  trail,
  view,
  chooseView,
  adjust,
  add,
}: GuideProps & {
  loopOnOpen: boolean;
  a: SwingClip;
  trail: Trail;
  b: SwingClip | null;
  view: View;
  chooseView: (view: View) => void;
  adjust: (clip: SwingClip) => void;
  add: () => void;
}) {
  const controls = usePlayback(a.file, a.marks.top);
  const [issue, setIssue] = useState("");
  const [opened, setOpened] = useState(false);
  const [aspect, setAspect] = useState(1);
  const drawing = useSwingGuides(
    { guides, onGuides, angle, onAngle },
    controls,
    aspect,
  );
  const { time, seek } = controls;
  const pair = view === "pair" ? b : null;
  const pro = view === "pro";
  const uncertainA = a.deliverySource === "approximate";
  const uncertainB = pair?.deliverySource === "approximate";
  const partnerRef = useRef<HTMLVideoElement>(null);
  const partnerTime = pair
    ? pairedTime(time, a.marks, pair.marks, pair.duration)
    : 0;
  const [transition, setTransition] = useState(false);
  const [proAttempt, retryPro] = useState(0);
  const film =
    proFilms[transition && angle === "downLine" ? "transition" : angle];
  const moment = swingPoints.reduce((best, item) =>
    Math.abs(time - a.marks[item]) < Math.abs(time - a.marks[best])
      ? item
      : best,
  );
  const joints = useJointReview(controls, aspect, trail, a);

  const comparison = useComparison(a, pair, aspect, seek);
  const ghost = comparison.enabled && !drawing.open && !joints.active;
  function replayBoth() {
    seek(film.marks.start === null ? a.marks.top : a.marks.start);
    controls.toggle();
  }

  function change(next: View) {
    comparison.stop();
    joints.close();
    drawing.finish();
    if (next === "pro" && opened && !pro) replayBoth();
    else seek(time);
    if (opened) setIssue("");
    chooseView(next);
  }
  return (
    <>
      <div className="swing-mode" role="group" aria-label="Review mode">
        <button aria-pressed={view === "solo"} onClick={() => change("solo")}>
          Solo
        </button>
        {b ? (
          <button aria-pressed={!!pair} onClick={() => change("pair")}>
            A vs B
          </button>
        ) : (
          <button onClick={() => add()}>
            <Plus size={16} />
            Compare
          </button>
        )}
        <button aria-pressed={pro} onClick={() => change("pro")}>
          Pro view
        </button>
      </div>
      <div className="swing-layout">
        <div>
          <Viewer
            first={pair ? "Swing A" : "You"}
            drawing={opened && !issue ? drawing : undefined}
            trail={opened && !issue ? trail : undefined}
            second={pair ? "Swing B" : pro ? film.credit.shortName : undefined}
            joints={opened && !issue && !pro ? joints : undefined}
          >
            <div className="swing-deck">
              <div
                className="swing-films"
                data-ghost={ghost}
                data-split={
                  !ghost &&
                  Boolean(pair || pro) &&
                  !drawing.open &&
                  !joints.active
                }
                data-landscape={aspect > 1.1}
              >
                <div
                  className="swing-shot"
                  style={{
                    opacity: ghost ? comparison.firstOpacity : undefined,
                  }}
                >
                  <Film
                    file={a.file}
                    videoRef={controls.ref}
                    label="Swing A"
                    ready={() => {
                      const video = controls.ref.current;
                      if (video)
                        setAspect(video.videoWidth / video.videoHeight);
                      if (loopOnOpen)
                        controls.repeat(
                          contactWindow(
                            a.marks.delivery,
                            a.marks.impact,
                            a.duration,
                          ),
                        );
                      else {
                        if (a.estimated)
                          controls.cue(
                            swingWindow(a.marks, a.duration),
                            false,
                            a.marks.top,
                          );
                        else seek(a.marks.top);
                      }
                      setOpened(true);
                    }}
                    fail={setIssue}
                    onPause={controls.pause}
                  />
                  {opened &&
                    trail.enabled &&
                    !drawing.open &&
                    !joints.active && (
                      <ClubTrail
                        top={a.marks.top}
                        controls={controls}
                        trail={trail}
                        aspect={aspect}
                      />
                    )}
                  {joints.active ? joints.overlay : drawing.layer}
                </div>
                {pair && !drawing.open && !joints.active && (
                  <Partner
                    comparison={comparison}
                    clip={pair}
                    target={partnerTime}
                    videoRef={partnerRef}
                    fail={setIssue}
                  />
                )}
                {pro && !drawing.open && (
                  <ProVideo
                    key={film.src + proAttempt}
                    film={film}
                    retry={() => retryPro((count) => count + 1)}
                    angle={angle}
                    controls={controls}
                    marks={a.marks}
                  />
                )}
                {joints.model}
                {opened && !drawing.open && !joints.model && (
                  <PictureToggle controls={controls} />
                )}
              </div>
              {joints.feedback}
              {opened ? (
                <Transport
                  duration={a.duration}
                  controls={controls}
                  motion={a.motion}
                  knees={joints.plot}
                  marks={Object.values(a.marks)}
                  checkpoints={a.marks}
                  onPlay={drawing.open ? drawing.finish : undefined}
                />
              ) : (
                !issue && <p role="status">Opening swing…</p>
              )}
            </div>
            {issue && (
              <p role="alert">{issue} Clear the review to start again.</p>
            )}
            <div className="swing-review-rail">
              {!joints.active && !drawing.open && comparison.tools}
              {drawing.open ? (
                drawing.tools
              ) : (
                <div
                  className="swing-jumps"
                  role="group"
                  aria-label="Jump to a checkpoint"
                >
                  {swingPoints.map((key) => (
                    <button
                      key={key}
                      onClick={() => seek(a.marks[key])}
                      aria-pressed={time === a.marks[key]}
                    >
                      {points[key].name}
                      <small>
                        {key === "delivery" && (uncertainA || uncertainB)
                          ? "≈ "
                          : ""}
                        {seconds(a.marks[key])}
                      </small>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </Viewer>
          <div className="swing-tools">
            {pro && opened && !drawing.open && (
              <button className="text-link" onClick={replayBoth}>
                <RotateCcw size={15} />
                Replay both
              </button>
            )}
            {(a.estimated || pair?.estimated) && (
              <span className="swing-fine">Estimated moments</span>
            )}
            <button className="text-link" onClick={() => adjust(a)}>
              <Pencil size={15} />
              {pair ? "Edit A" : "Edit marks"}
            </button>
            {pair && (
              <button className="text-link" onClick={() => adjust(pair)}>
                <Pencil size={15} />
                Edit B
              </button>
            )}
            {b && (
              <button className="text-link" onClick={() => add()}>
                Replace B
              </button>
            )}
          </div>
        </div>
        <section
          className="swing-panel swing-observation"
          aria-label="Swing insights"
        >
          {!joints.active && (
            <AnglePicker
              angle={angle}
              onAngle={(next) => {
                if (next !== angle) drawing.finish();
                onAngle(next);
              }}
            />
          )}
          {pro && angle === "downLine" && (
            <label className="swing-pro-select">
              Pro swing
              <select
                value={transition ? "transition" : "downLine"}
                onChange={(e) => setTransition(e.target.value === "transition")}
              >
                <option value="downLine">Suvichaya · Full swing</option>
                <option value="transition">D. Johnson · From top</option>
              </select>
            </label>
          )}
          {opened && !drawing.open && !joints.active && (
            <TrailFeedback
              trail={trail}
              aspect={aspect}
              controls={controls}
              duration={a.duration}
            />
          )}
          {trail.enabled &&
            !joints.active &&
            !drawing.open &&
            trail.points.length > 1 && (
              <div className="swing-trail-key">
                <span>Backswing</span>
                <span>Downswing</span>
              </div>
            )}
          <p className="swing-kicker">
            {time !== a.marks[moment]
              ? "Nearest checkpoint"
              : pro
                ? film.credit.player
                : pair
                  ? "Matched checkpoints"
                  : "Review point"}
          </p>
          <h2>{points[moment].name}</h2>
          {moment === "delivery" && (
            <p className="swing-fine">
              {pair && (uncertainA || uncertainB)
                ? uncertainA && uncertainB
                  ? "Shaft unclear · approximate delivery in both swings"
                  : "Shaft unclear · approximate delivery in swing " +
                    (uncertainA ? "A" : "B")
                : uncertainA
                  ? "Shaft unclear · approximate delivery"
                  : a.deliverySource === "shaft"
                    ? "Shaft closest to horizontal on the downswing"
                    : "Shaft parallel to the ground on the downswing"}
            </p>
          )}
          {joints.active ? null : pro ? (
            <>
              <p className="swing-fine">
                {film.marks.start === null && "This clip begins at the top. "}
                The pro video adjusts speed to match your checkpoints.
              </p>
              <ReferenceCredit reference={film.credit} clip />
            </>
          ) : (
            <>
              <Timing
                key={pair ? "pair" : "solo"}
                a={a}
                b={pair}
                jump={(key) => seek(a.marks[key])}
              />
            </>
          )}
        </section>
      </div>
    </>
  );
}

function Timing({
  a,
  b,
  jump,
}: {
  a: SwingClip;
  b: SwingClip | null;
  jump: (key: SwingPoint) => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  if (!a.realTime || (b && !b.realTime))
    return (
      <p className="swing-fine">
        Timing is hidden because a clip was recorded in slow motion.
      </p>
    );
  if ((a.estimated || b?.estimated) && !confirmed)
    return (
      <div className="swing-timing-check">
        <p className="swing-fine">
          Only confirm if the moments look right and the video plays at original
          speed.
        </p>
        <button className="text-link" onClick={() => setConfirmed(true)}>
          Confirm &amp; show timing
        </button>
      </div>
    );
  const gap = b ? timingDifference(a.marks, b.marks) : null;
  return (
    <>
      <table aria-label="Swing timing">
        <thead>
          <tr>
            <th scope="col">
              {a.estimated || b?.estimated ? "Estimated timing" : "Timing"}
            </th>
            <th scope="col">{b ? "A" : "Your swing"}</th>
            {b && <th scope="col">B</th>}
          </tr>
        </thead>
        <tbody>
          {(["back", "down", "ratio"] as const).map((key) => (
            <tr key={key}>
              <th scope="row">
                {{ back: "Backswing", down: "Downswing", ratio: "Tempo" }[key]}
              </th>
              {(b ? [a, b] : [a]).map((clip, i) => {
                const value = timing(clip.marks)[key];
                return (
                  <td key={i}>
                    {key === "ratio" ? value.toFixed(1) + ":1" : seconds(value)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {gap && (
        <div className="swing-gap">
          <h3>Largest timing gap</h3>
          {Math.abs(gap.delta) < 40 ? (
            <p>
              Each interval is within 0.04 s. Compare positions before drawing
              conclusions.
            </p>
          ) : (
            <>
              <p>
                {gap.name} took {seconds(Math.abs(gap.delta))}{" "}
                {gap.delta > 0 ? "longer" : "less"} in A than in B.
              </p>
              <button className="text-link" onClick={() => jump(gap.from)}>
                <AlignVerticalJustifyCenter size={17} />
                Jump to {points[gap.from].name.toLowerCase()}
              </button>
            </>
          )}
        </div>
      )}
      <p className="swing-fine">
        {b
          ? "The two views line up at your marks. Times use each original clip. "
          : "Tempo is backswing time divided by downswing time. "}
        Small gaps can come from frame rate or marking.
      </p>
    </>
  );
}
