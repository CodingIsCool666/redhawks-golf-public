import { useSyncExternalStore, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import { isStandaloneDisplay } from "../../infrastructure/browser/displayMode";
import "./deviceSettings.css";

const offlineStatusText = {
  ready: "App files ready for offline use.",
  waiting: "Offline setup pending. Keep the app open while connected.",
  unavailable: "Offline setup is unavailable in this browser.",
};

function watchOfflineSetup(onChange: () => void) {
  const workers = globalThis.navigator?.serviceWorker;
  workers?.addEventListener("controllerchange", onChange);
  return () => workers?.removeEventListener("controllerchange", onChange);
}

function readOfflineSetup() {
  const workers = globalThis.navigator?.serviceWorker;
  if (!workers) return "unavailable";
  return workers.controller ? "ready" : "waiting";
}

function InstallInstructions() {
  return (
    <dl className="install-instructions">
      <div>
        <dt>iPhone or iPad</dt>
        <dd>
          In Safari, tap <strong>Share</strong> and choose{" "}
          <strong>Add to Home Screen</strong>. Turn on{" "}
          <strong>Open as Web App</strong> if shown, then tap{" "}
          <strong>Add</strong>.
        </dd>
      </div>
      <div>
        <dt>Android</dt>
        <dd>
          Open Chrome’s menu. Choose <strong>Add to Home screen</strong> or{" "}
          <strong>Install and create shortcut</strong>, then choose{" "}
          <strong>Install</strong> if offered.
        </dd>
      </div>
      <div>
        <dt>Computer</dt>
        <dd>
          In Chrome, choose <strong>Install</strong> in the address bar if
          shown.
        </dd>
      </div>
    </dl>
  );
}

export function InstallHelp() {
  if (isStandaloneDisplay()) return null;
  return (
    <details className="sign-in-install">
      <summary>Install Redhawks Golf</summary>
      <InstallInstructions />
    </details>
  );
}

export function DeviceSettings({
  role,
  dataExport,
}: {
  role: "player" | "coach";
  dataExport?: ReactNode;
}) {
  const installed = isStandaloneDisplay();
  const offlineSetup = useSyncExternalStore(
    watchOfflineSetup,
    readOfflineSetup,
  );

  return (
    <div className="device-settings">
      <h1>Settings</h1>
      {role === "coach" && (
        <Link
          to="/coach/settings/seasons"
          className="panel device-settings-nav"
        >
          <span>Manage seasons</span>
          <ChevronRight size={18} aria-hidden="true" />
        </Link>
      )}
      <section
        className="panel device-settings-panel"
        aria-labelledby="offline-heading"
      >
        <h2 id="offline-heading">Offline access</h2>
        <p
          className="device-status"
          role="status"
          data-ready={offlineSetup === "ready"}
        >
          {offlineStatusText[offlineSetup]}
        </p>
        <p>
          {role === "player"
            ? "Sign in and start your round while connected. Reopen the app when you reconnect to sync rounds saved on this device."
            : "Connect to the team to open the coaching workspace and use team data."}
        </p>
        {installed && <p>You opened Redhawks Golf as an app.</p>}
      </section>
      {!installed && (
        <details className="panel settings-install">
          <summary>
            Install Redhawks Golf <ChevronRight size={18} aria-hidden="true" />
          </summary>
          <InstallInstructions />
        </details>
      )}
      {dataExport}
    </div>
  );
}
