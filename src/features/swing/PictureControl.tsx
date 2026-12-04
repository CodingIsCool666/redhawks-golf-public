import { ZoomIn } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { usePlayback } from "./Playback";

type Touch = { x: number; y: number };
export function PictureToggle({
  controls,
}: {
  controls: ReturnType<typeof usePlayback>;
}) {
  const element = useRef<HTMLButtonElement>(null);
  const fingers = useRef(new Map<number, Touch>());
  const dragged = useRef(false);
  const [zoom, setZoom] = useState({ x: 0, y: 0, scale: 1 });
  function reset() {
    setZoom({ x: 0, y: 0, scale: 1 });
  }
  useLayoutEffect(() => {
    const stage = element.current?.parentElement;
    if (!stage) return;
    stage.style.setProperty("--magnify", String(zoom.scale));
    stage.style.setProperty("--pan-x", zoom.x + "px");
    stage.style.setProperty("--pan-y", zoom.y + "px");
    return () => {
      for (const key of ["--magnify", "--pan-x", "--pan-y"])
        stage.style.removeProperty(key);
    };
  }, [zoom]);
  const tap = useRef<number | null>(null);
  const cancelTap = () => {
    if (tap.current !== null) clearTimeout(tap.current);
    tap.current = null;
  };
  useLayoutEffect(() => cancelTap, [controls.playing, zoom]);
  return (
    <>
      <button
        type="button"
        ref={element}
        className="swing-picture-toggle"
        data-playing={controls.playing}
        data-zoomed={zoom.scale > 1}
        aria-label={controls.playing ? "Pause video" : "Play video"}
        onPointerDown={(e) => {
          if (!fingers.current.size) dragged.current = false;
          if (fingers.current.size >= 2) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (fingers.current.size > 1) dragged.current = true;
        }}
        onPointerMove={(e) => {
          const before = fingers.current.get(e.pointerId);
          if (!before) return;
          const dx = e.clientX - before.x,
            dy = e.clientY - before.y;
          if (!dragged.current && Math.hypot(dx, dy) < 6) return;
          dragged.current = true;
          const partner = Array.from(fingers.current.values()).find(
            (p) => p !== before,
          );
          let ratio = 1;
          if (partner) {
            ratio =
              Math.hypot(e.clientX - partner.x, e.clientY - partner.y) /
              Math.max(
                4,
                Math.hypot(before.x - partner.x, before.y - partner.y),
              );
          }
          fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          const target = e.currentTarget;
          const area = target.getBoundingClientRect();
          const film =
            target.parentElement?.querySelector<HTMLVideoElement>(
              ".swing-shot video",
            );
          const shot = film?.closest(".swing-shot")?.getBoundingClientRect();
          const width = shot?.width ?? area.width,
            height = shot?.height ?? area.height;
          const aspect =
            film && film.videoWidth && film.videoHeight
              ? film.videoWidth / film.videoHeight
              : width / height;
          const focal = partner
            ? { x: (before.x + partner.x) / 2, y: (before.y + partner.y) / 2 }
            : before;
          const bound = (value: number, size: number, scale: number) =>
            Math.sign(value) *
            Math.min(Math.abs(value), (size * (scale - 1)) / 2);
          setZoom((old) => {
            const scale = Math.min(4, Math.max(1, old.scale * ratio));
            const shift = 1 - scale / old.scale;
            return {
              scale,
              x: bound(
                old.x +
                  dx / (partner ? 2 : 1) +
                  (focal.x - area.left - area.width / 2 - old.x) * shift,
                Math.min(width, height * aspect),
                scale,
              ),
              y: bound(
                old.y +
                  dy / (partner ? 2 : 1) +
                  (focal.y - area.top - area.height / 2 - old.y) * shift,
                Math.min(height, width / aspect),
                scale,
              ),
            };
          });
        }}
        onLostPointerCapture={(e) => fingers.current.delete(e.pointerId)}
        onClick={(e) => {
          if (e.detail && dragged.current) return;
          if (zoom.scale > 1 && e.detail) {
            if (tap.current !== null) {
              cancelTap();
              reset();
            } else
              tap.current = window.setTimeout(() => {
                tap.current = null;
                controls.toggle();
              }, 260);
            return;
          }
          controls.toggle();
        }}
      />
      <button
        type="button"
        className="picture-scale"
        aria-label={zoom.scale > 1 ? "Reset zoom" : "Zoom in"}
        onClick={() =>
          zoom.scale > 1 ? reset() : setZoom({ scale: 2, x: 0, y: 0 })
        }
      >
        <span>
          {zoom.scale > 1 ? zoom.scale.toFixed(1) + "×" : <ZoomIn size={16} />}
        </span>
      </button>
    </>
  );
}
