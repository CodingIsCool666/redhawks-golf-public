import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./app/App";
import { AppErrorBoundary, StartupError } from "./app/AppErrorBoundary";
import { AppUpdateNotice } from "./app/AppUpdateNotice";
import { parseDemoEnvironment } from "./infrastructure/firebase/demoEnvironment";
import "./styles/app.css";

const mount = document.getElementById("root");
if (!mount) throw new Error("The application mount point is missing.");

const root = createRoot(mount);
const config = parseDemoEnvironment(import.meta.env);

if (config.success) {
  root.render(
    <main className="standalone-status" aria-busy="true">
      <img src="/icons/icon-192.png" width="48" height="48" alt="" />
      <p role="status">Opening Redhawks Golf</p>
    </main>,
  );
  void import("./infrastructure/firebase/demoClient")
    .then(({ initializeDemoServices }) => {
      const services = initializeDemoServices(config.data);
      root.render(
        <StrictMode>
          <AppErrorBoundary>
            <BrowserRouter>
              <App {...services} />
            </BrowserRouter>
            <AppUpdateNotice />
          </AppErrorBoundary>
        </StrictMode>,
      );
    })
    .catch(() => root.render(<StartupError />));
} else {
  root.render(<StartupError />);
}
