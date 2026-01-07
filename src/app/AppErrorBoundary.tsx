import { Component } from "react";
import type { ReactNode } from "react";

export function StartupError() {
  return (
    <main className="standalone-status">
      <img src="/icons/icon-192.png" width="48" height="48" alt="" />
      <h1>Redhawks Golf couldn’t start</h1>
      <p>
        Reload the app. If this continues, check that the local preview is
        configured.
      </p>
      <button
        className="button button-primary"
        onClick={() => window.location.reload()}
      >
        Reload app
      </button>
    </main>
  );
}

export class AppErrorBoundary extends Component<
  { children: ReactNode; fallback?: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed
      ? (this.props.fallback ?? <StartupError />)
      : this.props.children;
  }
}
