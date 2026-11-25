import { useEffect, useState } from "react";

import { Navigate, useLocation } from "react-router-dom";
import type { IdentityRepository } from "../../application/identity/repository";
import type { Invitation } from "../../domain/identity/schemas";
import { invitationKey } from "../../domain/identity/invitations";
import type { AuthService } from "../../infrastructure/firebase/authService";
import { SignOutButton } from "./AuthScreens";
import { IdentityFrame } from "./IdentityFrame";
import { useIdentityRecord } from "./useIdentityRecord";

export function ApplicantAccess({
  email,
  uid,
  revoked,
  repository,
  auth,
}: {
  email: string | null;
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
  const newApplicant = state.status === "ready" && !revoked && request === null;
  const [checkedEmail, setCheckedEmail] = useState<string | null>(null);
  const [checkFailed, setCheckFailed] = useState(false);
  const checking = newApplicant && !!email && email !== checkedEmail;
  useEffect(() => {
    if (!checking || !email || checkFailed) return;
    let current = true;
    void repository.activateCoachApproval(uid, email).then(
      (activated) => {
        // The parent opens a workspace only after a confirmed membership snapshot.
        if (current && !activated) setCheckedEmail(email);
      },
      () => {
        if (current) setCheckFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [checking, checkFailed, email, repository, uid]);
  const pending = request?.status === "pending";
  const denied = request?.status === "denied";
  const canApply =
    state.status === "ready" &&
    (request?.status === "reset" ||
      request?.status === "cancelled" ||
      (!revoked && request === null));

  async function updateRequest(
    action: "submit" | "cancel",
    invite?: Invitation,
  ) {
    setBusy(true);
    setError("");
    try {
      if (action === "cancel") await repository.cancelRequest(uid);
      else if (invite) await repository.submitRequest(uid, invite);
    } catch {
      setError("Team access couldn’t be updated. Refresh and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (checking && checkFailed) {
    return (
      <IdentityFrame title="Team access unavailable">
        <p className="identity-copy" role="alert">
          We couldn’t check your access. Try again or ask your team
          administrator for help.
        </p>
        <div className="identity-actions">
          <button
            className="button button-primary"
            onClick={() => setCheckFailed(false)}
          >
            Try again
          </button>
          <SignOutButton
            auth={auth}
            onError={() => setError("Sign-out failed. Try again.")}
          />
          {error && <p role="alert">{error}</p>}
        </div>
      </IdentityFrame>
    );
  }
  if ((state.status === "loading" && !revoked) || checking) {
    return (
      <IdentityFrame title="Checking team access">
        <p role="status">Checking your account…</p>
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
            approval. If you cancel, you’ll need a new invitation.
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
          Ask your coach to reopen your request and issue a new invitation.
        </p>
      )}
      {canApply && (
        <CheckInvitation
          key={email}
          email={email}
          repository={repository}
          busy={busy}
          submit={(invite) => void updateRequest("submit", invite)}
        />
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

function CheckInvitation({
  email,
  ...props
}: {
  email: string | null;
  repository: IdentityRepository;
  busy: boolean;
  submit: (invitation: Invitation) => void;
}) {
  const [key, setKey] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    if (email)
      void invitationKey(email).then(
        (id) => {
          if (current) setKey(id);
        },
        () => {
          if (current) setKey("");
        },
      );
    return () => {
      current = false;
    };
  }, [email]);
  if (!email || key === "")
    return (
      <p role="alert">Your verified address is unavailable. Sign in again.</p>
    );
  if (!key) return <p role="status">Checking your invitation…</p>;
  return <InvitationDetails id={key} {...props} />;
}

function InvitationDetails({
  id,
  repository,
  busy,
  submit,
}: {
  id: string;
  repository: IdentityRepository;
  busy: boolean;
  submit: (invitation: Invitation) => void;
}) {
  const { state, retry } = useIdentityRecord(id, repository.watchInvitation);
  if (state.status === "loading" || busy)
    return (
      <p role="status">
        {busy ? "Sending request…" : "Checking your invitation…"}
      </p>
    );
  if (state.status === "unavailable")
    return (
      <>
        <p role="alert">Can’t check your invitation right now.</p>
        <button className="button button-secondary" onClick={retry}>
          Try again
        </button>
      </>
    );
  const invite = state.value;
  if (!invite)
    return (
      <p className="identity-copy" role="status">
        No invitation for this address yet. Ask your coach to invite the email
        you verified, or sign in with your invited address.
      </p>
    );
  return (
    <div className="identity-form">
      <p>
        Your coach invited <strong>{invite.displayName}</strong>. If that’s you,
        send your request to join the roster.
      </p>
      <button
        type="button"
        className="button button-primary"
        onClick={() => submit(invite)}
      >
        Request access
      </button>
    </div>
  );
}
