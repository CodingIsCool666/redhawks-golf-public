import { references, type SwingAngle } from "./points";

export type AnglePickerProps = {
  angle: SwingAngle;
  onAngle: (angle: SwingAngle) => void;
};

export function AnglePicker({ angle, onAngle }: AnglePickerProps) {
  return (
    <div
      className="swing-mode swing-angle"
      role="group"
      aria-label="Camera angle"
    >
      {(["downLine", "faceOn"] as const).map((key) => (
        <button
          type="button"
          key={key}
          aria-pressed={angle === key}
          onClick={() => onAngle(key)}
        >
          {references[key].name}
        </button>
      ))}
    </div>
  );
}
