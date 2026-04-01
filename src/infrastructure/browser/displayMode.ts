export function isStandaloneDisplay() {
  return (
    typeof window !== "undefined" &&
    (window.matchMedia?.("(display-mode: standalone)").matches === true ||
      ("standalone" in navigator && navigator.standalone === true))
  );
}
