import { ArrowLeft, Images, LockKeyhole } from "lucide-react";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useDraftUpdateGuard } from "../../app/draftUpdateGuard";
import { emptyGuides } from "../../domain/golf/swingGuides";
import { AnglePicker, type AnglePickerProps } from "./AnglePicker";
import { SwingCamera } from "./SwingCamera";
import type { Capture } from "./swingCapture";
import { ClipEditor } from "./ClipEditor";
import { useClubTrail } from "./ClubTrail";
import {
  points,
  proPoints,
  references,
  type ProPoint,
  type SwingAngle,
  type SwingClip,
} from "./points";
import { Replay, type View } from "./Replay";
import { ReferenceCredit } from "./ProVideo";
import "./swing.css";

type Editing = {
  file: File;
  second: boolean;
  original?: SwingClip;
  capture?: Capture;
};

export default function SwingReview({
  practicePath,
}: {
  practicePath: string;
}) {
  const [a, setA] = useState<SwingClip | null>(null);
  const [b, setB] = useState<SwingClip | null>(null);
  const [view, setView] = useState<View>("solo");
  const [loopOnOpen, setLoopOnOpen] = useState(false);
  const [angle, setAngle] = useState<SwingAngle>("downLine");
  const [guides, setGuides] = useState(emptyGuides);
  const trail = useClubTrail();
  const reference = references[angle];
  const [edit, setEdit] = useState<Editing | null>(null);
  const [clear, setClear] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const top = useRef<HTMLDivElement>(null);
  useDraftUpdateGuard(Boolean(a || edit));

  function focusReview(hasClip = false) {
    if (!hasClip) setLoopOnOpen(false);
    setClear(false);
    requestAnimationFrame(() => {
      title.current?.focus({ preventScroll: true });
      if (hasClip && window.innerHeight < 780)
        top.current?.scrollIntoView({ block: "start" });
      else window.scrollTo(0, 0);
    });
  }
  function finish(clip: SwingClip, replayImpact = false) {
    setLoopOnOpen(replayImpact);
    if (edit?.second) {
      setB(clip);
      setView("pair");
    } else setA(clip);
    setEdit(null);
    focusReview(true);
  }

  function changeAngle(next: SwingAngle) {
    if (next !== angle) setGuides({ ...guides, vertical: null });
    setAngle(next);
  }

  return (
    <div className="swing-review" data-active={!!(edit || a)}>
      <div className="swing-top" ref={top}>
        <Link className="back-link" to={practicePath}>
          <ArrowLeft size={17} />
          Practice
        </Link>
        {a && !edit && (
          <button
            className="text-link"
            onClick={() => setClear(!clear)}
            aria-expanded={clear}
          >
            Clear review
          </button>
        )}
      </div>
      <h1 tabIndex={-1} ref={title}>
        Swing review
      </h1>
      {clear && (
        <div className="swing-confirm" role="group" aria-label="Clear review">
          <p>
            Clear this review? This also removes any in-app recording. Videos
            you chose from your library stay on your device.
          </p>
          <button
            className="button button-secondary"
            onClick={() => setClear(false)}
          >
            Keep review
          </button>
          <button
            className="button button-primary"
            onClick={() => {
              setA(null);
              setB(null);
              setGuides(emptyGuides);
              trail.clear();
              setView("solo");
              focusReview();
            }}
          >
            Clear now
          </button>
        </div>
      )}
      <input
        hidden
        ref={input}
        type="file"
        accept="video/*"
        aria-label={a ? "Select second swing" : "Select first swing"}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) {
            setEdit({ file, second: Boolean(a) });
            focusReview();
          }
        }}
      />
      {edit ? (
        <ClipEditor
          {...edit}
          firstClip={edit.second ? a : null}
          trail={trail}
          guides={guides}
          onGuides={setGuides}
          angle={angle}
          onAngle={changeAngle}
          cancel={() => {
            if (!a) {
              setGuides(emptyGuides);
              trail.clear();
            }
            setEdit(null);
            focusReview(!!a);
          }}
          retry={() => input.current?.click()}
          done={finish}
        />
      ) : a ? (
        <Replay
          loopOnOpen={loopOnOpen}
          a={a}
          b={b}
          trail={trail}
          guides={guides}
          onGuides={setGuides}
          angle={angle}
          onAngle={changeAngle}
          view={view}
          chooseView={setView}
          add={() => input.current?.click()}
          adjust={(original) => {
            setEdit({ file: original.file, original, second: original === b });
            focusReview();
          }}
        />
      ) : (
        <Welcome
          angle={angle}
          onAngle={setAngle}
          review={(capture) => {
            setEdit({ file: capture.file, second: false, capture });
            focusReview(true);
          }}
          choose={() => input.current?.click()}
        />
      )}
      <p className="swing-private">
        <LockKeyhole size={15} />
        <span>Clips stay on this device. Leaving clears the review.</span>
      </p>
      {!edit && !a && <ReferenceCredit reference={reference} />}
    </div>
  );
}

function Welcome({
  choose,
  review,
  angle,
  onAngle,
}: AnglePickerProps & { choose: () => void; review: (clip: Capture) => void }) {
  const [selected, setSelected] = useState<ProPoint>("top");
  const zoom = useRef<HTMLDialogElement>(null);
  const reference = references[angle];
  return (
    <div className="swing-welcome">
      <div className="swing-pick">
        <div className="swing-choose">
          <button className="button button-primary" onClick={choose}>
            <Images size={18} aria-hidden="true" />
            Choose a swing
          </button>
          <SwingCamera review={review} />
          <p className="swing-fine">Clips up to 30 sec · No uploads</p>
        </div>
      </div>
      <section className="swing-reference" aria-labelledby="pro-review-title">
        <AnglePicker angle={angle} onAngle={onAngle} />
        <h2 id="pro-review-title">{reference.player}</h2>
        <div className="swing-photos">
          {proPoints.map((key) => (
            <button
              key={key}
              type="button"
              aria-haspopup="dialog"
              aria-label={points[key].name}
              onClick={() => {
                setSelected(key);
                zoom.current?.showModal();
              }}
            >
              <img alt={reference[key].alt} src={reference[key].photo} />
              <span>{points[key].name}</span>
            </button>
          ))}
        </div>
        <dialog
          ref={zoom}
          className="swing-zoom"
          aria-label={points[selected].name}
        >
          <img alt={reference[selected].alt} src={reference[selected].photo} />
          <form method="dialog">
            <strong>{points[selected].name}</strong>
            <button>Done</button>
          </form>
        </dialog>
      </section>
      <details className="swing-info">
        <summary>Tracking &amp; privacy</summary>
        <p>
          Analyze swing and body tracking use about 20 MB on first download.
          Depth and hidden joints are estimates. Recordings are silent and
          aren’t saved to Photos.
        </p>
        <a
          href="/mediapipe-notice.txt"
          className="text-link"
          target="_blank"
          rel="noopener noreferrer"
        >
          MediaPipe notices
        </a>
        {" · "}
        <a
          href="/mediapipe-license.txt"
          className="text-link"
          target="_blank"
          rel="noopener noreferrer"
        >
          License
        </a>
      </details>
    </div>
  );
}
