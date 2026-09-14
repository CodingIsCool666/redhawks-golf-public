import {
  ArrowLeftRight,
  ChartNoAxesColumnIncreasing,
  ClipboardList,
  House,
  LayoutDashboard,
  Target,
  UsersRound,
} from "lucide-react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { samplePracticePath } from "../features/preview/samplePractice";
import { useWorkspaceNavigation } from "./useWorkspaceNavigation";

const playerLinks = [
  { label: "Home", to: "/preview/player/home", icon: House },
  { label: "Practice", to: samplePracticePath, icon: Target },
  { label: "Rounds", to: "/preview/player/rounds", icon: ClipboardList },
  {
    label: "Stats",
    to: "/preview/player/stats",
    icon: ChartNoAxesColumnIncreasing,
  },
  { label: "Team", to: "/preview/player/team", icon: UsersRound },
];
const coachLinks = [
  { label: "Overview", to: "/preview/coach/overview", icon: LayoutDashboard },
  { label: "Players", to: "/preview/coach/players", icon: UsersRound },
];

function Brand({ to }: { to: string }) {
  return (
    <Link className="brand" to={to}>
      <img src="/icons/icon-192.png" width="40" height="40" alt="" />
      <span>Redhawks Golf</span>
    </Link>
  );
}

function Navigation({
  links,
  className,
  label,
}: {
  links: typeof playerLinks;
  className: string;
  label: string;
}) {
  return (
    <nav className={className} aria-label={label}>
      {links.map(({ label, to, icon: Icon }) => (
        <NavLink to={to} className="nav-link" key={to}>
          <Icon size={19} aria-hidden="true" strokeWidth={1.8} />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

export function WorkspaceLayout({ role }: { role: "player" | "coach" }) {
  const isCoach = role === "coach";
  const links = isCoach ? coachLinks : playerLinks;
  const label = isCoach ? "Coach navigation" : "Player navigation";
  const homePath = isCoach ? "/preview/coach/overview" : "/preview/player/home";
  const otherRole = isCoach ? "Player" : "Coach";
  useWorkspaceNavigation();

  return (
    <div
      className={
        isCoach ? "workspace coach-workspace" : "workspace player-workspace"
      }
    >
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      {isCoach && (
        <aside className="coach-rail">
          <Brand to={homePath} />
          <Navigation links={links} className="rail-nav" label={label} />
        </aside>
      )}
      <div className="workspace-body">
        <header className="workspace-header">
          <div className="header-inner">
            <div className={isCoach ? "coach-mobile-brand" : undefined}>
              <Brand to={homePath} />
            </div>
            {isCoach ? (
              <span className="coach-workspace-label">Coach workspace</span>
            ) : (
              <Navigation links={links} className="desktop-nav" label={label} />
            )}
            <div className="header-actions preview-actions">
              <span className="header-sample-label">Sample data</span>
              <Link
                className="preview-switch"
                to={
                  isCoach ? "/preview/player/home" : "/preview/coach/overview"
                }
                aria-label={otherRole + " view in the sample workspace"}
              >
                <ArrowLeftRight
                  size={15}
                  strokeWidth={1.8}
                  aria-hidden="true"
                />
                <span>
                  {otherRole}
                  <span className="preview-role-label"> view</span>
                </span>
              </Link>
              <Link className="preview-sign-in" to="/login">
                Sign in
              </Link>
            </div>
          </div>
        </header>
        <Navigation
          links={links}
          className={isCoach ? "mobile-nav" : "mobile-nav player-navigation"}
          label={label}
        />
        <main className="workspace-content" id="main-content" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
