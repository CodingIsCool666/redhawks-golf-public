import { Maximize2, Minimize2 } from "lucide-react";
import {
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { TrailButton, type Trail } from "./ClubTrail";

const shortScreen =
  "(max-height: 780px), (max-width: 600px) and (max-height: 940px)";
function subscribeToHeight(update: () => void) {
  const query = window.matchMedia(shortScreen);
  query.addEventListener("change", update);
  return () => query.removeEventListener("change", update);
}
function isShort() {
  return window.matchMedia(shortScreen).matches;
}

// Keep the same video elements, URLs, playhead and marks when expanding.
// A native modal puts the transport above the tab bar and traps focus.
export function Viewer({
  first,
  second,
  children,
  cancelEdit,
  exitLabel,
  drawing,
  trail,
  joints,
}: {
  first: string;
  second?: string;
  children: ReactNode;
  cancelEdit?: () => void;
  exitLabel?: string;
  trail?: Trail;
  joints?: {
    active: boolean;
    toolbar: ReactNode;
    button: ReactNode;
    close: () => void;
  };
  drawing?: {
    open: boolean;
    finish: () => void;
    button: ReactNode;
    camera: ReactNode;
  };
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(
    () =>
      !!cancelEdit &&
      window.matchMedia("(max-width: 789px), (max-height: 550px)").matches,
  );
  const [pane, setPane] = useState("both");
  const [keepInline, setKeepInline] = useState(false);
  // The four marks and orbit control would sit behind the tab bar on a
  // short phone. Use the same modal as Enlarge while the tool is open.
  const compact = useSyncExternalStore(subscribeToHeight, isShort);
  const autoExpand = !!joints?.active && !keepInline && compact;
  const large = expanded || autoExpand;

  useLayoutEffect(() => {
    const stage = ref.current;
    if (!stage || stage.matches(":modal") === large) return;
    stage.close();
    if (large) stage.showModal();
    else {
      stage.show();
      if (window.innerHeight < 780) stage.scrollIntoView({ block: "start" });
    }
    toggle.current?.focus({ preventScroll: true });
  }, [large]);

  function resize() {
    setExpanded(!large);
    setKeepInline(large && !!joints?.active);
    setPane("both");
  }

  return (
    <dialog
      ref={ref}
      open
      className="swing-viewer"
      data-pane={drawing?.open || joints?.active ? "both" : pane}
      data-joints={joints?.active ? "active" : joints ? "available" : undefined}
      data-drawing={!!drawing?.open}
      data-editing={!!cancelEdit}
      aria-label="Swing viewer"
      onCancel={(e) => {
        e.preventDefault();
        if (joints?.active) joints.close();
        else if (drawing?.open) drawing.finish();
        else if (large) resize();
      }}
    >
      <div className="swing-viewer-bar">
        {joints?.active ? (
          joints.toolbar
        ) : (
          <>
            {large && cancelEdit && !drawing?.open && (
              <button onClick={cancelEdit}>{exitLabel}</button>
            )}
            {drawing?.open ? (
              drawing.camera
            ) : large && second ? (
              <div role="group" aria-label="Show swing">
                {Object.entries({ first, both: "Both", second }).map(
                  ([key, name]) => (
                    <button
                      key={key}
                      aria-pressed={pane === key}
                      onClick={() => setPane(key)}
                    >
                      {name}
                    </button>
                  ),
                )}
              </div>
            ) : large && cancelEdit && drawing ? null : (
              <span>
                {first}
                {second && "  /  " + second}
              </span>
            )}
            {trail &&
              !drawing?.open &&
              !(large && second && pane === "second") && (
                <TrailButton trail={trail} />
              )}
            {(!large || !second || drawing?.open) && drawing?.button}
            {(!large || !second) && !drawing?.open && joints?.button}
          </>
        )}
        <button
          ref={toggle}
          onClick={resize}
          aria-label={large ? (cancelEdit ? "Shrink" : "Done") : "Enlarge"}
        >
          {large ? (
            <>
              <Minimize2 size={16} />
              <span>{cancelEdit ? "Shrink" : "Done"}</span>
            </>
          ) : (
            <>
              <Maximize2 size={16} />
              <span>Enlarge</span>
            </>
          )}
        </button>
      </div>
      {children}
    </dialog>
  );
}
