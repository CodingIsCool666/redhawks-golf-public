import {
  Check,
  ChevronDown,
  Circle,
  Minus,
  PenLine,
  Slash,
  Trash2,
  Undo2,
  ScanLine,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  emptyGuides,
  type GuidePoint,
  type GuideTool,
  type SwingGuides,
} from "../../domain/golf/swingGuides";
import type { usePlayback } from "./Playback";
import type { AnglePickerProps } from "./AnglePicker";
import { references } from "./points";
import { GuideLayer } from "./GuideLayer";
import { readSetup, scanBody } from "./guideFrame";
import "./guides.css";

export type GuideProps = AnglePickerProps & {
  guides: SwingGuides;
  onGuides: (next: SwingGuides) => void;
};

const hasLines = (g: SwingGuides) => g.shaft || g.head || g.vertical !== null;

export function useSwingGuides(
  { angle, onAngle, guides, onGuides }: GuideProps,
  { ref: videoRef, toggle }: ReturnType<typeof usePlayback>,
  aspect: number,
) {
  const [open, setOpen] = useState(false);
  const [tool, setTool] = useState<GuideTool>("shaft");
  const [anchor, setAnchor] = useState<GuidePoint | null>(null);
  const [proposal, setProposal] = useState<
    | {
        lines: SwingGuides;
        label: string;
        canAddBody: boolean;
      }
    | "scanning"
    | null
  >(null);
  const [notice, setNotice] = useState("");
  const pending = useRef<AbortController | null>(null);
  const [undo, setUndo] = useState<SwingGuides[]>([]);
  const faceOn = angle === "faceOn";
  const line = references[angle].line;

  function discard() {
    pending.current?.abort();
    pending.current = null;
    setNotice("");
    setProposal(null);
    setAnchor(null);
  }
  useEffect(() => {
    const video = videoRef.current;
    if (!open || !video) return;
    video.addEventListener("seeking", discard);
    return () => {
      video.removeEventListener("seeking", discard);
      pending.current?.abort();
    };
  }, [open, videoRef]);
  function select(next: GuideTool) {
    discard();
    setTool(next);
  }
  function commit(next: SwingGuides) {
    if (next === guides) return;
    setUndo((items) => [...items.slice(-11), guides]);
    onGuides(next);
    select(tool);
  }
  async function scan(camera = angle, includeBody = false) {
    select("shaft");
    const frame = readSetup(videoRef.current, camera);
    if (!frame) {
      setNotice("Pause on a clear setup frame and try Auto.");
      return;
    }
    const existing = camera === angle ? guides : { ...guides, vertical: null };
    const next = { ...existing };
    const labels: string[] = [];
    if (frame.lines && !next.shaft) {
      next.shaft = frame.lines.shaft;
      labels.push("shaft");
    }
    if (frame.lines && camera === "faceOn" && next.vertical === null) {
      next.vertical = frame.lines.ballX;
      labels.push("ball");
    }
    const canAddBody =
      !next.head || (camera === "downLine" && next.vertical === null);
    if (includeBody && canAddBody) {
      const controller = new AbortController();
      pending.current = controller;
      setProposal("scanning");
      const body = await scanBody(frame.image, controller.signal);
      if (controller.signal.aborted) return;
      pending.current = null;
      setProposal(null);
      if (body === "unavailable" && !labels.length) {
        setNotice("Body tracking unavailable. Choose a tool to draw by hand.");
        return;
      }
      if (body && body !== "unavailable") {
        if (!next.head && body.head) {
          next.head = body.head;
          labels.push("head");
        }
        if (
          camera === "downLine" &&
          next.vertical === null &&
          body.hip !== null
        ) {
          next.vertical = body.hip;
          labels.push("hips");
        }
      }
    }
    if (!labels.length) {
      setNotice(
        includeBody
          ? "No new guides found. Try a clearer frame or draw by hand."
          : camera === "faceOn"
            ? "No clear match. Try Auto to find your head."
            : "No clear match. Try Auto for head and hips.",
      );
      return;
    }
    const label =
      labels.includes("head") || labels.includes("hips")
        ? "Check " + new Intl.ListFormat("en").format(labels)
        : "Suggested " +
          labels.join(" and ") +
          (labels.length === 1 ? " line" : " lines");
    setProposal({ lines: next, label, canAddBody: canAddBody && !includeBody });
  }
  function start() {
    const video = videoRef.current;
    if (!video) return;
    if (!video.paused) toggle();
    setOpen(true);
    if (!hasLines(guides)) void scan();
  }
  function finish() {
    select(tool);
    setOpen(false);
    setUndo([]);
  }
  const hint = {
    vertical: faceOn
      ? "Tap the ball at setup."
      : "Tap the back of your hips at setup.",
    head: "Tap your head, or drag from its center to size the circle.",
    shaft: anchor
      ? "Now tap the grip."
      : guides.shaft
        ? "Tap near either end to move it."
        : "Tap the clubhead, then the grip.",
  };
  const labels = { vertical: line, shaft: "shaft line", head: "head circle" };
  const choices = [
    ["shaft", "Shaft", Slash],
    ["head", "Head", Circle],
    ["vertical", faceOn ? "Ball" : "Hips", Minus],
  ] as const;

  return {
    open,
    finish,
    camera: (
      <label className="swing-camera">
        {references[angle].name}
        <ChevronDown size={15} />
        <select
          aria-label="Guide camera angle"
          value={angle}
          onChange={(e) => {
            const next = e.target.value === "faceOn" ? "faceOn" : "downLine";
            if (next === angle) return;
            onAngle(next);
            setUndo([]);
            if (!guides.head && !guides.shaft) void scan(next);
            else select(tool);
          }}
        >
          <option value="downLine">{references.downLine.name}</option>
          <option value="faceOn">{references.faceOn.name}</option>
        </select>
      </label>
    ),
    button: (
      <button
        type="button"
        className="swing-guide-toggle"
        aria-expanded={open}
        onClick={open ? finish : start}
      >
        {open ? !proposal && <Check size={17} /> : <PenLine size={16} />}
        {open ? (proposal ? "Cancel" : "Finish") : "Guides"}
      </button>
    ),
    layer: (open || hasLines(guides)) && (
      <GuideLayer
        key={open && !proposal ? tool : "view"}
        aspect={aspect}
        guides={proposal && proposal !== "scanning" ? proposal.lines : guides}
        placement={
          open && !proposal
            ? {
                tool,
                label: labels[tool],
                anchor,
                commit,
                beginShaft: (p) => {
                  setNotice("");
                  setAnchor(p);
                },
              }
            : null
        }
      />
    ),
    tools: open && (
      <div className="swing-draw-tools" role="group" aria-label="Drawing tools">
        {proposal === "scanning" ? (
          <>
            <p role="status">Finding setup guides on this device…</p>
            <div className="swing-proposal">
              <button onClick={() => select("shaft")}>Draw by hand</button>
            </div>
          </>
        ) : proposal ? (
          <>
            <p role="status">{proposal.label}</p>
            <div className="swing-proposal">
              <button onClick={() => select("shaft")}>Dismiss</button>
              {proposal.canAddBody && (
                <button
                  aria-label="Auto draw at setup"
                  onClick={() => void scan(angle, true)}
                >
                  <ScanLine size={16} /> Auto
                </button>
              )}
              <button onClick={() => commit(proposal.lines)}>
                <Check size={16} />
                Keep
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="swing-pens">
              <button
                onClick={() => void scan(angle, true)}
                aria-label="Auto draw at setup"
                disabled={
                  !!guides.head && !!guides.shaft && guides.vertical !== null
                }
              >
                <ScanLine size={18} />
                Auto
              </button>
              {choices.map(([key, name, Icon]) => (
                <button
                  key={key}
                  data-pen={key}
                  aria-pressed={tool === key}
                  onClick={() => select(key)}
                >
                  <Icon size={17} />
                  {name}
                </button>
              ))}
              <button
                aria-label="Undo drawing"
                disabled={!undo.length && !anchor}
                onClick={() => {
                  const previous = undo.at(-1);
                  if (!anchor && previous) {
                    onGuides(previous);
                    setUndo(undo.slice(0, -1));
                  }
                  select(tool);
                }}
              >
                <Undo2 size={18} />
              </button>
              <button
                aria-label="Clear drawings"
                disabled={!hasLines(guides) && !anchor}
                onClick={() => {
                  select(tool);
                  if (hasLines(guides)) commit(emptyGuides);
                }}
              >
                <Trash2 size={17} />
              </button>
            </div>
            <p id="swing-draw-hint" aria-live="polite">
              {notice || hint[tool]}
            </p>
          </>
        )}
      </div>
    ),
  };
}
