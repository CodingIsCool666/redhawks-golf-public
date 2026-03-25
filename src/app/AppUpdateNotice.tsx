import { useState } from "react";
import type { ReactNode } from "react";
import { DraftUpdateGuard } from "./draftUpdateGuard";

export function AppUpdates({
  children,
  needsRefresh,
  applyUpdate,
  dismissUpdate,
}: {
  children: ReactNode;
  needsRefresh: boolean;
  applyUpdate: () => Promise<void>;
  dismissUpdate: () => void;
}) {
  const [blocked, setBlocked] = useState(false);
  const [updateFailed, setUpdateFailed] = useState(false);
  const [updating, setUpdating] = useState(false);

  return (
    <DraftUpdateGuard.Provider value={setBlocked}>
      <div inert={updating || undefined}>{children}</div>
      {needsRefresh && (
        <aside className="update-notice" aria-label="App update">
          <p role="status">
            {updating
              ? "Updating the app…"
              : blocked
                ? "Finish saving the scorecard before updating."
                : updateFailed
                  ? "The update failed. You can try again."
                  : "An app update is ready."}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              className="button button-primary"
              disabled={blocked || updating}
              onClick={() => {
                setUpdateFailed(false);
                setUpdating(true);
                void applyUpdate().catch(() => {
                  setUpdateFailed(true);
                  setUpdating(false);
                });
              }}
            >
              Update
            </button>
            <button
              className="button button-secondary"
              disabled={updating}
              onClick={dismissUpdate}
            >
              Later
            </button>
          </div>
        </aside>
      )}
    </DraftUpdateGuard.Provider>
  );
}
