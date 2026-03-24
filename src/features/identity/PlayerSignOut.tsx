import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { AuthService } from "../../infrastructure/firebase/authService";
import { SignOutButton } from "./AuthScreens";

export function PlayerSignOut({
  uid,
  auth,
  onError,
}: {
  uid: string;
  auth: AuthService;
  onError: () => void;
}) {
  const [review, setReview] = useState<"drafts" | "storage-error" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const prompt = useRef<HTMLDialogElement>(null);
  const action = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = prompt.current;
    if (review && !dialog?.open) dialog?.showModal();
    if (!review && dialog?.open) dialog.close();
  }, [review]);

  async function checkDrafts() {
    setError("");
    try {
      const { practiceDrafts } = await import("../practice/practiceDrafts");
      if (!(await practiceDrafts(uid).hasSavedDraft())) return true;
      setReview("drafts");
    } catch {
      setReview("storage-error");
    }
    return false;
  }

  async function confirmSignOut() {
    setBusy(true);
    setError("");
    try {
      if (review === "drafts") {
        const { practiceDrafts } = await import("../practice/practiceDrafts");
        await practiceDrafts(uid).discardSavedDrafts();
      }
      await auth.signOut();
    } catch {
      setError("Sign-out couldn’t finish. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SignOutButton
        auth={auth}
        onError={onError}
        beforeSignOut={checkDrafts}
        actionRef={action}
      />
      <dialog
        ref={prompt}
        className="draft-sign-out-dialog"
        aria-labelledby="draft-sign-out-title"
        aria-describedby="draft-sign-out-detail"
        onCancel={(event) => {
          event.preventDefault();
          if (!busy) setReview(null);
        }}
        onClose={() => action.current?.focus()}
      >
        <h2 id="draft-sign-out-title">Review drafts before signing out</h2>
        <p id="draft-sign-out-detail">
          {review === "drafts"
            ? "This device has round drafts. Open Rounds to review or sync them, or discard them before signing out."
            : "This device couldn’t check for saved drafts. You can stay signed in or sign out with the drafts kept on this device."}
        </p>
        {error && (
          <p className="identity-error" role="alert">
            {error}
          </p>
        )}
        <div className="identity-actions">
          {review === "drafts" && !busy && (
            <Link
              className="button button-primary"
              to="/player/rounds"
              onClick={() => setReview(null)}
            >
              Open Rounds
            </Link>
          )}
          <button
            type="button"
            className="button button-secondary"
            disabled={busy}
            onClick={() => setReview(null)}
          >
            Stay signed in
          </button>
          <button
            type="button"
            className="text-link"
            disabled={busy}
            onClick={() => void confirmSignOut()}
          >
            {busy
              ? "Signing out…"
              : review === "drafts"
                ? "Discard drafts and sign out"
                : "Sign out and keep drafts"}
          </button>
        </div>
      </dialog>
    </>
  );
}
