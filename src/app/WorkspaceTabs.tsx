import type { LucideIcon } from "lucide-react";
import { Link, useLocation } from "react-router-dom";

export type WorkspaceTab = {
  label: string;
  mobileLabel?: string;
  to: string;
  icon: LucideIcon;
  includes?: (path: string) => boolean;
};

export function WorkspaceTabs({
  links,
  className,
  label,
  entering,
}: {
  links: WorkspaceTab[];
  className: string;
  label: string;
  entering?: boolean;
}) {
  const { pathname } = useLocation();

  return (
    <nav
      className={className}
      aria-label={label}
      data-entry={entering || undefined}
    >
      {links.map(({ label, mobileLabel, to, icon: Icon, includes }) => {
        const current =
          pathname === to ||
          pathname.startsWith(to + "/") ||
          includes?.(pathname);
        return (
          <Link
            key={to}
            to={to}
            className="nav-link"
            aria-current={current ? "page" : undefined}
            aria-label={mobileLabel ? label : undefined}
            onClick={(event) => {
              // Re-selecting the tab root keeps the current filters and avoids a history entry.
              if (
                pathname !== to ||
                event.button !== 0 ||
                event.ctrlKey ||
                event.metaKey ||
                event.altKey ||
                event.shiftKey
              )
                return;
              event.preventDefault();
              document
                .getElementById("main-content")
                ?.focus({ preventScroll: true });
              window.scrollTo({
                top: 0,
                behavior: window.matchMedia?.(
                  "(prefers-reduced-motion: reduce)",
                ).matches
                  ? "instant"
                  : "smooth",
              });
            }}
          >
            <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
            <span className={mobileLabel ? "full-tab-label" : undefined}>
              {label}
            </span>
            {mobileLabel && (
              <span className="short-tab-label">{mobileLabel}</span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
