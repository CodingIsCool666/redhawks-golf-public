import { lazy, StrictMode, Suspense, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, matchPath } from "react-router-dom";
import { useRegisterSW } from "virtual:pwa-register/react";
import { App, previewRoutePath } from "./app/App";
import { AppErrorBoundary, StartupError } from "./app/AppErrorBoundary";
import { AppUpdates } from "./app/AppUpdateNotice";
import { reloadAfterServiceWorkerUpdate } from "./app/serviceWorkerUpdate";
import { isAppleHomeScreenApp } from "./infrastructure/browser/displayMode";
import type { TeamRepositories } from "./features/identity/IdentityRoutes";
import {
  getFirebasePreviewEndpoint,
  readFirebaseEnvironment,
  type FirebaseEnvironment,
} from "./infrastructure/firebase/firebaseEnvironment";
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

function OpeningApp() {
  return (
    <main className="standalone-status" aria-busy="true">
      <img src="/icons/icon-192.png" width="48" height="48" alt="" />
      <p role="status">Opening Redhawks Golf</p>
    </main>
  );
}

async function prepareAccount(config: FirebaseEnvironment) {
  const [{ IdentityRoutes }, { initializeFirebaseAuth }] = await Promise.all([
    import("./features/identity/IdentityRoutes"),
    import("./infrastructure/firebase/firebaseAuthClient"),
  ]);
  const connection = initializeFirebaseAuth(config);
  let teamRepositories: Promise<TeamRepositories> | undefined;
  function loadTeamRepositories() {
    return (teamRepositories ??=
      import("./infrastructure/firebase/firebaseClient").then(
        ({ initializeFirebaseRepositories }) =>
          initializeFirebaseRepositories(connection),
      ));
  }

  return {
    default: function AccountAccess() {
      return (
        <IdentityRoutes
          auth={connection.authService}
          loadTeamRepositories={loadTeamRepositories}
        />
      );
    },
  };
}

async function preparePreview() {
  const { PreviewApp } = await import("./app/PreviewApp");
  return { default: PreviewApp };
}

async function openApp(config: FirebaseEnvironment) {
  getFirebasePreviewEndpoint(config, window.location.origin);
  const loadAccount = () => prepareAccount(config);
  const isPreview =
    import.meta.env.MODE === "emulator" &&
    matchPath(previewRoutePath, window.location.pathname) !== null;
  const AccountAccess = isPreview
    ? lazy(loadAccount)
    : (await loadAccount()).default;
  const PreviewApp =
    import.meta.env.MODE !== "emulator"
      ? null
      : isPreview
        ? (await preparePreview()).default
        : lazy(preparePreview);

  root.render(
    <StrictMode>
      <AppErrorBoundary>
        <ServiceWorkerUpdates>
          <BrowserRouter>
            <Suspense fallback={<OpeningApp />}>
              <App
                account={<AccountAccess />}
                preview={PreviewApp && <PreviewApp />}
              />
            </Suspense>
          </BrowserRouter>
        </ServiceWorkerUpdates>
      </AppErrorBoundary>
    </StrictMode>,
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
  root.render(<OpeningApp />);
  void openApp(config).catch(() => root.render(<StartupError />));
} else {
  root.render(<StartupError />);
}
