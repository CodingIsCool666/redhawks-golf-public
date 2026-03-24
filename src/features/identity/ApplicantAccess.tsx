import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Navigate, useLocation } from "react-router-dom";
import type { IdentityRepository } from "../../application/identity/repository";
import { displayNameSchema } from "../../domain/identity/schemas";
import type { AuthService } from "../../infrastructure/firebase/authService";
import { SignOutButton } from "./AuthScreens";
import { IdentityFrame } from "./IdentityFrame";
import { useIdentityRecord } from "./useIdentityRecord";

export function ApplicantAccess({
  uid,
  revoked,
  repository,
  auth,
}: {
  uid: string;
  revoked: boolean;
  repository: IdentityRepository;
  auth: AuthService;
}) {
  const { state, retry } = useIdentityRecord(uid, repository.watchRequest);
  const { pathname } = useLocation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draftCleanup, setDraftCleanup] = useState<"removed" | "error" | null>(
    null,
  );
  useEffect(() => {
    if (!revoked) return;
    let current = true;
    void import("../practice/practiceDrafts")
      .then(({ practiceDrafts }) =>
        current ? practiceDrafts(uid).discardSavedDrafts() : 0,
      )
      .then(
        (removed) => {
          if (current && removed > 0) setDraftCleanup("removed");
        },
        () => {
          if (current) setDraftCleanup("error");
        },
      );
    return () => {
      current = false;
    };
  }, [revoked, uid]);
  const request = state.status === "ready" ? state.value : null;
  const pending = request?.status === "pending";
  const denied = request?.status === "denied";
  const canApply =
    state.status === "ready" &&
    (request?.status === "reset" ||
      request?.status === "cancelled" ||
      (!revoked && request === null));

  async function updateRequest(action: "submit" | "cancel", name?: string) {
    setBusy(true);
    setError("");
    try {
      if (action === "cancel") await repository.cancelRequest(uid);
      else if (name !== undefined) await repository.submitRequest(uid, name);
    } catch {
      setError("Team access couldn’t be updated. Refresh and try again.");
    } finally {
      setBusy(false);
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = new FormData(event.currentTarget).get("displayName");
    const name = displayNameSchema.safeParse(
      typeof input === "string" ? input.trim() : "",
    );
    if (!name.success) {
      setError("Enter the name your coach knows you by.");
      return;
    }
    void updateRequest("submit", name.data);
  }

  if (state.status === "loading" && !revoked) {
    return (
      <IdentityFrame title="Checking team access">
        <p role="status">Loading your request…</p>
      </IdentityFrame>
    );
  }

  const route =
    pending || denied || (!revoked && request?.status === "approved")
      ? "/pending"
      : revoked && !canApply
        ? "/access-revoked"
        : "/join";
  if (pathname !== route && state.status === "ready")
    return <Navigate to={route} replace />;

  const title =
    revoked && !pending && !canApply
      ? "Access revoked"
      : state.status === "unavailable"
        ? "Team access unavailable"
        : pending
          ? "Request pending"
          : denied
            ? "Request declined"
            : canApply
              ? "Request team access"
              : "Checking approval";

  return (
    <IdentityFrame title={title}>
      {revoked && draftCleanup === "removed" && (
        <p className="identity-copy" role="status">
          Round drafts on this device were removed.
        </p>
      )}
      {revoked && draftCleanup === "error" && (
        <p className="identity-error" role="alert">
          This device couldn’t remove your saved drafts.
        </p>
      )}
      {state.status === "unavailable" && (
        <>
          <p className="identity-copy">Check your connection and try again.</p>
          <button className="button button-primary" onClick={retry}>
            Try again
          </button>
        </>
      )}
      {pending && (
        <>
          <p className="identity-copy">
            Your coach can review your request. This screen updates after
            approval.
          </p>
          <button
            className="button button-secondary"
            disabled={busy}
            onClick={() => void updateRequest("cancel")}
          >
            Cancel request
          </button>
        </>
      )}
      {(denied || (revoked && !pending && !canApply)) && (
        <p className="identity-copy">
          Ask your coach to reopen your request if you should have access.
        </p>
      )}
      {canApply && (
        <form
          className="identity-form"
          aria-describedby={error ? "join-request-error" : undefined}
          onSubmit={submit}
        >
          <label>
            Name your coach recognizes
            <input
              name="displayName"
              type="text"
              required
              maxLength={80}
              autoComplete="name"
              defaultValue={request?.displayName ?? ""}
            />
          </label>
          <button
            className="button button-primary"
            type="submit"
            disabled={busy}
          >
            {busy ? "Sending…" : "Request access"}
          </button>
        </form>
      )}
      {state.status === "ready" &&
        !pending &&
        !denied &&
        !revoked &&
        !canApply && (
          <p className="identity-copy">
            Checking your approved membership. Try again if this continues.
          </p>
        )}
      {error && (
        <p className="identity-error" role="alert" id="join-request-error">
          {error}
        </p>
      )}
      <div className="identity-actions">
        <SignOutButton
          auth={auth}
          onError={() => setError("Sign-out failed. Try again.")}
        />
      </div>
    </IdentityFrame>
  );
}
