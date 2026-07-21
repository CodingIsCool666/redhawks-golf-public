import { initializeApp } from "firebase/app";
import {
  browserSessionPersistence,
  connectAuthEmulator,
  indexedDBLocalPersistence,
  initializeAuth,
  inMemoryPersistence,
} from "firebase/auth";
import { isStandaloneDisplay } from "../browser/displayMode";
import { createAuthService } from "./authService";
import {
  getFirebasePreviewEndpoint,
  type FirebaseEnvironment,
} from "./firebaseEnvironment";

export function initializeFirebaseAuth(config: FirebaseEnvironment) {
  const isBrowser = typeof window !== "undefined";
  const origin = isBrowser ? window.location.origin : undefined;
  const isEmulator = config.VITE_FIREBASE_MODE === "emulator";
  const preview = getFirebasePreviewEndpoint(config, origin);
  const app = initializeApp({
    projectId: config.VITE_FIREBASE_PROJECT_ID,
    ...(isEmulator
      ? { apiKey: "emulator-only" }
      : {
          apiKey: config.VITE_FIREBASE_API_KEY,
          appId: config.VITE_FIREBASE_APP_ID,
          authDomain: config.VITE_FIREBASE_AUTH_DOMAIN,
        }),
  });

  const persistence = isStandaloneDisplay()
    ? [indexedDBLocalPersistence, browserSessionPersistence]
    : isBrowser
      ? browserSessionPersistence
      : inMemoryPersistence;
  const auth = initializeAuth(app, { persistence });
  if (isEmulator) {
    connectAuthEmulator(auth, preview?.origin ?? "http://127.0.0.1:9099", {
      disableWarnings: true,
    });
  }

  return {
    app,
    auth,
    authService: createAuthService(auth),
    isEmulator,
    preview,
  };
}
