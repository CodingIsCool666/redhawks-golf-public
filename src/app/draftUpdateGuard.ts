import { createContext, useContext, useLayoutEffect } from "react";

export const DraftUpdateGuard = createContext<
  ((blocked: boolean) => void) | null
>(null);

export function useDraftUpdateGuard(blocked: boolean) {
  const report = useContext(DraftUpdateGuard);
  useLayoutEffect(() => {
    if (!report) return;
    report(blocked);
    return () => report(false);
  }, [blocked, report]);
}
