import { FirebaseError } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  onIdTokenChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import type { Auth } from "firebase/auth";

export type AuthSession = {
  uid: string;
  email: string | null;
  emailVerified: boolean;
};

export function createAuthService(auth: Auth) {
  function currentUser() {
    if (!auth.currentUser) throw new Error("Sign-in is required.");
    return auth.currentUser;
  }

  return {
    watch(receive: (session: AuthSession | null) => void, failed: () => void) {
      return onIdTokenChanged(
        auth,
        (user) =>
          // Firestore verifies the token independently before any team access.
          receive(
            user
              ? {
                  uid: user.uid,
                  email: user.email,
                  emailVerified: user.emailVerified,
                }
              : null,
          ),
        failed,
      );
    },
    async signIn(email: string, password: string) {
      await signInWithEmailAndPassword(auth, email, password);
    },
    async register(email: string, password: string) {
      await createUserWithEmailAndPassword(auth, email, password);
    },
    signOut: () => signOut(auth),
    sendVerification: () => sendEmailVerification(currentUser()),
    async refreshVerification() {
      const user = currentUser();
      // Refresh the token Firestore uses before reload publishes the new profile.
      const token = await user.getIdTokenResult(true);
      if (token.claims.email_verified !== true) return false;
      await reload(user);
      return user.emailVerified;
    },
    async resetPassword(email: string) {
      try {
        await sendPasswordResetEmail(auth, email);
      } catch (error) {
        // Match the response for existing accounts without exposing account enrollment.
        if (
          !(error instanceof FirebaseError) ||
          error.code !== "auth/user-not-found"
        )
          throw error;
      }
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
