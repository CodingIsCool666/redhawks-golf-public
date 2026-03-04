import type { DrillVersion } from "../../domain/golf/drill";

export function DrillInstructions({
  protocol,
}: {
  protocol: Pick<DrillVersion, "setup" | "instructions">;
}) {
  return (
    <div className="drill-instructions">
      <div>
        <h3>Setup</h3>
        <p>{protocol.setup}</p>
      </div>
      <div>
        <h3>Instructions and scoring</h3>
        <p>{protocol.instructions}</p>
      </div>
    </div>
  );
}
