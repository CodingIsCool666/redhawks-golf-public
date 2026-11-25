import { Eye, EyeOff } from "lucide-react";
import { useEffect, useState } from "react";
import type { FormEvent, Ref } from "react";
import { Link } from "react-router-dom";
import { z } from "zod";
import type { AuthService } from "../../infrastructure/firebase/authService";
import { InstallHelp } from "./DeviceSettings";
import { IdentityFrame } from "./IdentityFrame";

const emailSchema = z.email().max(254);

export function AccountForm({
  auth,
  mode,
}: {
  auth: AuthService;
  mode: "login" | "register" | "reset";
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [sent, setSent] = useState(false);
  const registering = mode === "register";
  const resetting = mode === "reset";
  const title = registering
    ? "Create an account"
    : resetting
      ? "Reset your password"
      : "Sign in";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const email = emailSchema.safeParse(String(form.get("email") ?? "").trim());
    const password = String(form.get("password") ?? "");
    if (!email.success) {
      setError("Enter a valid email address.");
      return;
    }
    if (registering && password.length < 8) {
      setError("Use at least eight characters for your password.");
      return;
    }
    setShowPassword(false);
    setBusy(true);
    setError("");
    setSent(false);
    try {
      if (registering) await auth.register(email.data, password);
      else if (resetting) {
        await auth.resetPassword(email.data);
        setSent(true);
      } else await auth.signIn(email.data, password);
    } catch {
      setError(
        resetting
          ? "Your reset request couldn’t be sent. Try again."
          : registering
            ? "Your account couldn’t be created. Check the details and try again."
            : "Sign-in failed. Check your details and connection, then try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <IdentityFrame title={title}>
      {registering && (
        <p className="identity-copy">
          Team access is invite only. Use the exact email your coach invited.
          Already registered? Sign in instead.
        </p>
      )}
      <form
        className="identity-form"
        aria-describedby={error ? "account-form-error" : undefined}
        onSubmit={(event) => void submit(event)}
      >
        <div className="identity-field">
          <label htmlFor="account-email">Email</label>
          <input
            id="account-email"
            name="email"
            type="email"
            required
            maxLength={254}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
          />
        </div>
        {!resetting && (
          <div className="identity-field">
            <label htmlFor="account-password">Password</label>
            <div className="password-entry">
              <input
                id="account-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoCapitalize="none"
                spellCheck={false}
                autoCorrect="off"
                required
                minLength={registering ? 8 : undefined}
                autoComplete={registering ? "new-password" : "current-password"}
                aria-describedby={registering ? "password-length" : undefined}
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-controls="account-password"
                disabled={busy}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setShowPassword(!showPassword)}
              >
                {showPassword ? (
                  <EyeOff size={19} aria-hidden="true" />
                ) : (
                  <Eye size={19} aria-hidden="true" />
                )}
              </button>
            </div>
            {registering && (
              <small id="password-length">Use at least eight characters.</small>
            )}
          </div>
        )}
        {error && (
          <p className="identity-error" role="alert" id="account-form-error">
            {error}
          </p>
        )}
        {sent && (
          <p role="status">
            If this email can reset its password, a link will arrive shortly.
          </p>
        )}
        <button className="button button-primary" type="submit" disabled={busy}>
          {busy ? "Working…" : resetting ? "Send reset link" : title}
        </button>
      </form>
      <div className="identity-links">
        {mode === "login" ? (
          <>
            <Link className="text-link" to="/register">
              Create an account
            </Link>
            <Link className="text-link" to="/forgot-password">
              Forgot password?
            </Link>
          </>
        ) : (
          <Link className="text-link" to="/login">
            Back to sign in
          </Link>
        )}
        {import.meta.env.MODE === "emulator" && (
          <Link className="text-link" to="/preview/player/home">
            View sample app
          </Link>
        )}
      </div>
      {mode === "login" && <InstallHelp />}
    </IdentityFrame>
  );
}

export function SignOutButton({
  auth,
  onError,
  beforeSignOut,
  actionRef,
}: {
  auth: AuthService;
  onError: () => void;
  beforeSignOut?: () => Promise<boolean>;
  actionRef?: Ref<HTMLButtonElement>;
}) {
  const [busy, setBusy] = useState(false);
  async function signOut() {
    setBusy(true);
    try {
      if (beforeSignOut && !(await beforeSignOut())) return;
      await auth.signOut();
    } catch {
      onError();
    } finally {
      setBusy(false);
    }
  }
  return (
    <button
      className="button button-secondary"
      type="button"
      ref={actionRef}
      disabled={busy}
      onClick={() => void signOut()}
    >
      {busy ? "Signing out…" : "Sign out"}
    </button>
  );
}

export function VerifyEmail({ auth }: { auth: AuthService }) {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(false);

  useEffect(() => {
    if (!cooldown) return;
    const timer = setTimeout(() => setCooldown(false), 30_000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  async function verify(action: "send" | "check") {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (action === "send") {
        await auth.sendVerification();
        setCooldown(true);
        setMessage(
          "Verification email sent. Check your inbox and Spam folder. Open the link, then return here.",
        );
      } else if (!(await auth.refreshVerification())) {
        setMessage(
          "Open the link in your verification email, then check again.",
        );
      }
    } catch {
      setError(
        "Verification couldn’t be completed. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <IdentityFrame title="Verify your email">
      <p className="identity-copy">
        Choose Send verification email, then open the link in your inbox. Check
        Spam if it’s missing.
      </p>
      {message && (
        <p className="identity-copy" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="identity-error" role="alert">
          {error}
        </p>
      )}
      <div className="identity-actions">
        <button
          className="button button-primary"
          disabled={busy}
          onClick={() => void verify("check")}
        >
          I’ve verified my email
        </button>
        <button
          className="button button-secondary"
          disabled={busy || cooldown}
          onClick={() => void verify("send")}
        >
          {cooldown ? "Email sent" : "Send verification email"}
        </button>
        <SignOutButton
          auth={auth}
          onError={() => setError("Sign-out failed. Try again.")}
        />
      </div>
    </IdentityFrame>
  );
}
