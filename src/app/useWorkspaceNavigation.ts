import { useLayoutEffect, useRef } from "react";
import { useLocation } from "react-router-dom";

export function useWorkspaceNavigation() {
  const { pathname } = useLocation();
  const previousPath = useRef(pathname);

  // New screens start at the top. Editing a filter or changing a query
  // parameter keeps the current focus and scroll position.
  useLayoutEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    const main = document.getElementById("main-content");
    // A destination can already have focused its heading or restored a roster row.
    const active = document.activeElement;
    if (active !== main && main?.contains(active)) return;
    main?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [pathname]);
}
