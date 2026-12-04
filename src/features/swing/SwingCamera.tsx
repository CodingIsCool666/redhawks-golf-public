import { flushSync } from "react-dom";
import { SwitchCamera, Video } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useDraftUpdateGuard } from "../../app/draftUpdateGuard";
import {
  recordingFormat,
  recordingLimit,
  recordTake,
  type Capture,
} from "./swingCapture";
import "./swingCamera.css";

type Phase = "closed" | "opening" | "ready" | "recording" | "ending" | "error";
const failed = "Couldn’t record this swing. Try again or choose a clip.";
const release = (stream: MediaStream) =>
  stream.getTracks().forEach((track) => track.stop());

export function SwingCamera({ review }: { review: (take: Capture) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const preview = useRef<HTMLVideoElement>(null);
  const current = useRef<MediaStream | null>(null);
  const take = useRef<ReturnType<typeof recordTake> | null>(null);
  const attempt = useRef(0);
  const previewTimer = useRef(0);
  const [phase, setPhase] = useState<Phase>("closed");
  const [seconds, setSeconds] = useState(0);
  const [front, setFront] = useState(false);
  const [issue, setIssue] = useState("");
  const format = recordingFormat();
  useDraftUpdateGuard(phase !== "closed");

  const reset = useCallback(() => {
    attempt.current++;
    clearTimeout(previewTimer.current);
    take.current?.discard();
    take.current = null;
    if (current.current) release(current.current);
    current.current = null;
    if (preview.current) preview.current.srcObject = null;
  }, []);
  const close = useCallback(() => {
    reset();
    dialog.current?.close();
    setPhase("closed");
  }, [reset]);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) close();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", close);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", close);
      reset();
    };
  }, [close, reset]);

  function problem(message: string) {
    reset();
    setIssue(message);
    setPhase("error");
  }
  async function open(selfie: boolean) {
    if (!format || document.hidden) return;
    reset();
    const id = attempt.current;
    flushSync(() => setPhase("opening"));
    const video = preview.current;
    if (!video) return;
    if (!dialog.current?.open) dialog.current?.showModal();
    setFront(selfie);
    setSeconds(0);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: selfie ? "user" : "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        },
      });
      if (attempt.current !== id || document.hidden) {
        release(stream);
        return;
      }
      current.current = stream;
      const track = stream.getVideoTracks()[0];
      if (!track || track.readyState !== "live")
        return problem("Camera unavailable. Try again or choose a clip.");
      track.onended = () => {
        if (id === attempt.current)
          problem("Camera disconnected. Try again or choose a clip.");
      };
      setFront(
        (track.getSettings().facingMode ??
          (selfie ? "user" : "environment")) === "user",
      );
      video.srcObject = stream;
      // A stream can be live without ever delivering its first frame.
      // Only time out the preview after permission has been granted.
      previewTimer.current = window.setTimeout(() => {
        if (attempt.current === id)
          problem("No camera picture. Try again or choose a clip.");
      }, 8000);
      await video.play();
      if (attempt.current === id) {
        clearTimeout(previewTimer.current);
        setPhase("ready");
      }
    } catch (error) {
      if (attempt.current === id)
        problem(
          error instanceof DOMException && error.name === "NotAllowedError"
            ? "Camera access is off. Allow it in your browser settings or choose a clip."
            : "Couldn’t open the camera. Close other camera apps or choose a clip.",
        );
    }
  }
  function start() {
    if (!current.current || !preview.current || !format || phase !== "ready")
      return;
    try {
      take.current = recordTake(
        preview.current,
        current.current,
        format,
        setSeconds,
        () => setPhase("ending"),
        (clip) => {
          close();
          review(clip);
        },
        () => problem(failed),
      );
      setPhase("recording");
    } catch {
      problem(failed);
    }
  }
  const recording = phase === "recording";
  if (!format) return null;
  return (
    <>
      <button
        type="button"
        className="button button-secondary take-camera-open"
        aria-haspopup="dialog"
        onClick={() => void open(false)}
      >
        <Video size={18} aria-hidden="true" />
        Record swing
      </button>
      <dialog
        className="take-camera"
        ref={dialog}
        aria-label="Record swing"
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
      >
        <header>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <strong role="status">
            {recording ? (
              <>
                <i aria-hidden="true" />
                Recording
              </>
            ) : phase === "ready" ? (
              "Preview"
            ) : phase === "opening" ? (
              "Opening…"
            ) : phase === "ending" ? (
              "Replay…"
            ) : (
              "Camera"
            )}
          </strong>
          {recording ? (
            <time>0:{String(seconds).padStart(2, "0")}</time>
          ) : (
            phase === "ready" && (
              <button
                type="button"
                aria-label="Switch camera"
                onClick={() => void open(!front)}
              >
                <SwitchCamera size={21} />
              </button>
            )
          )}
        </header>
        <div className="swing-live">
          {phase !== "closed" && (
            <video
              aria-label="Camera preview"
              playsInline
              muted
              disablePictureInPicture
              disableRemotePlayback
              ref={preview}
              data-front={front}
              hidden={phase === "error"}
            />
          )}
          {phase === "error" && <p role="alert">{issue}</p>}
        </div>
        <footer>
          {phase === "error" ? (
            <button type="button" onClick={() => void open(front)}>
              Try again
            </button>
          ) : (
            <>
              <span>
                {recording
                  ? "Auto-stop after swing"
                  : "Silent · " + recordingLimit + " sec max"}
              </span>
              <button
                type="button"
                className="take-control"
                aria-label={recording ? "Stop recording" : "Start recording"}
                data-recording={recording}
                disabled={!recording && phase !== "ready"}
                onClick={() => (recording ? take.current?.stop() : start())}
              >
                <span />
              </button>
              <span>{recording ? "Tap to stop" : "Auto replay · ½×"}</span>
            </>
          )}
        </footer>
      </dialog>
    </>
  );
}
