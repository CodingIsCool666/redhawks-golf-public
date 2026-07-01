import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { useRegisterSW } from "virtual:pwa-register/react";
import { App } from "./app/App";
import { AppErrorBoundary, StartupError } from "./app/AppErrorBoundary";
import { AppUpdates } from "./app/AppUpdateNotice";
import { reloadAfterServiceWorkerUpdate } from "./app/serviceWorkerUpdate";
import { isAppleHomeScreenApp } from "./infrastructure/browser/displayMode";
import { readFirebaseEnvironment } from "./infrastructure/firebase/firebaseEnvironment";
import "./styles/app.css";

function ServiceWorkerUpdates({ children }: { children: ReactNode }) {
  // Reload only in the tab that accepted the update.
  const {
    needRefresh: [needsRefresh, setNeedsRefresh],
  } = useRegisterSW({ onNeedReload: () => undefined });
  return (
    <AppUpdates
      needsRefresh={needsRefresh}
      applyUpdate={reloadAfterServiceWorkerUpdate}
      dismissUpdate={() => setNeedsRefresh(false)}
    >
      {children}
    </AppUpdates>
  );
}

const mount = document.getElementById("root");
if (!mount) throw new Error("The application mount point is missing.");
document.documentElement.toggleAttribute(
  "data-apple-home-screen",
  isAppleHomeScreenApp(),
);

const root = createRoot(mount);
const config = readFirebaseEnvironment(import.meta.env.MODE, import.meta.env);

if (config) {
  root.render(
    <main className="standalone-status" aria-busy="true">
      <img src="/icons/icon-192.png" width="48" height="48" alt="" />
      <p role="status">Opening Redhawks Golf</p>
    </main>,
  );
  void import("./infrastructure/firebase/firebaseClient")
    .then(({ initializeFirebaseServices }) => {
      const services = initializeFirebaseServices(config);
      root.render(
        <StrictMode>
          <AppErrorBoundary>
            <ServiceWorkerUpdates>
              <BrowserRouter>
                <App {...services} />
              </BrowserRouter>
            </ServiceWorkerUpdates>
          </AppErrorBoundary>
        </StrictMode>,
      );
    })
    .catch(() => root.render(<StartupError />));
} else {
  root.render(<StartupError />);
}
