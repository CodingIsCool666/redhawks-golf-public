export function isAppleHomeScreenApp() {
  return (
    typeof navigator !== "undefined" &&
    "standalone" in navigator &&
    navigator.standalone === true
  );
}

export function isStandaloneDisplay() {
  return (
    typeof window !== "undefined" &&
    (window.matchMedia?.("(display-mode: standalone)").matches === true ||
      isAppleHomeScreenApp())
  );
}
