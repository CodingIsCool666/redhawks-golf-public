import { useCallback, useEffect, useState } from "react";
import type { IdentityRead } from "../../application/identity/repository";

export function useIdentityRecord<T>(
  uid: string,
  watch: (
    uid: string,
    receive: (result: IdentityRead<T>) => void,
  ) => () => void,
) {
  const [{ state, lastReady }, setRead] = useState<{
    state: IdentityRead<T> | { status: "loading" };
    lastReady: T | null;
  }>({ state: { status: "loading" }, lastReady: null });
  const setState = useCallback(
    (next: IdentityRead<T> | { status: "loading" }) => {
      setRead((previous) => ({
        state: next,
        lastReady: next.status === "ready" ? next.value : previous.lastReady,
      }));
    },
    [],
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => setState({ status: "unavailable" }), 8000);
    const offline = () => setState({ status: "unavailable" });
    const online = () => {
      setState({ status: "loading" });
      setAttempt((value) => value + 1);
    };
    const stop = watch(uid, (result) => {
      clearTimeout(timer);
      setState(result);
    });
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    return () => {
      clearTimeout(timer);
      stop();
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
    };
  }, [uid, watch, attempt, setState]);

  return {
    state,
    lastReady,
    retry() {
      setState({ status: "loading" });
      setAttempt((value) => value + 1);
    },
  };
}
