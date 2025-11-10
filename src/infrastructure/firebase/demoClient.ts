import { initializeApp } from "firebase/app";
import {
  connectAuthEmulator,
  initializeAuth,
  inMemoryPersistence,
} from "firebase/auth";
import {
  connectFirestoreEmulator,
  initializeFirestore,
  memoryLocalCache,
} from "firebase/firestore";
import { parseDemoEnvironment } from "./demoEnvironment";
import type { DemoEnvironment } from "./demoEnvironment";

export function initializeDemoClient(environment: DemoEnvironment) {
  const config = parseDemoEnvironment(environment);
  if (!config.success) {
    throw new Error("The Firebase emulator configuration is required.");
  }

  const app = initializeApp({
    projectId: config.data.VITE_FIREBASE_PROJECT_ID,
    apiKey: "emulator-only",
  });

  const auth = initializeAuth(app, { persistence: inMemoryPersistence });
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });

  const db = initializeFirestore(app, { localCache: memoryLocalCache() });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);

  return { app, auth, db };
}
