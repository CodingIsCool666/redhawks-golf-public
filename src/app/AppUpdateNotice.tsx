import { useState } from "react";
import { useRegisterSW } from "virtual:pwa-register/react";

export function AppUpdateNotice() {
  const [updateFailed, setUpdateFailed] = useState(false);
  const {
    needRefresh: [needsRefresh, setNeedsRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needsRefresh) return null;

  return (
    <aside className="update-notice" aria-label="App update">
      <p role="status">
        {updateFailed
          ? "The update failed. You can try again."
          : "An app update is ready."}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          className="button button-primary"
          onClick={() => {
            setUpdateFailed(false);
            void updateServiceWorker(true).catch(() => setUpdateFailed(true));
          }}
        >
          Update
        </button>
        <button
          className="button button-secondary"
          onClick={() => setNeedsRefresh(false)}
        >
          Later
        </button>
      </div>
    </aside>
  );
}
