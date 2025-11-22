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

export type AuthSession = { uid: string; emailVerified: boolean };

export function createAuthService(auth: Auth) {
  function currentUser() {
    if (!auth.currentUser) throw new Error("Sign-in is required.");
    return auth.currentUser;
  }

  return {
    watch(receive: (session: AuthSession | null) => void, failed: () => void) {
      let generation = 0;
      const unobserve = onIdTokenChanged(
        auth,
        (user) => {
          const current = ++generation;
          if (!user) {
            receive(null);
            return;
          }
          void user.getIdTokenResult().then(
            (token) => {
              if (current !== generation) return;
              receive({
                uid: user.uid,
                emailVerified: token.claims.email_verified === true,
              });
            },
            () => {
              if (current === generation) failed();
            },
          );
        },
        failed,
      );
      return () => {
        generation += 1;
        unobserve();
      };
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
      await reload(user);
      await user.getIdToken(true);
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
