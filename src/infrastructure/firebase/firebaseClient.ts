import { initializeApp } from "firebase/app";
import {
  connectAuthEmulator,
  browserSessionPersistence,
  indexedDBLocalPersistence,
  initializeAuth,
  inMemoryPersistence,
} from "firebase/auth";
import {
  connectFirestoreEmulator,
  initializeFirestore,
  memoryLocalCache,
} from "firebase/firestore";
import { isStandaloneDisplay } from "../browser/displayMode";
import {
  getDevicePreviewEndpoint,
  parseDemoEnvironment,
  type DemoEnvironment,
  type FirebaseEnvironment,
} from "./firebaseEnvironment";
import { createAuthService } from "./authService";
import { createIdentityRepository } from "./identityRepository";
import { createCourseLibrary } from "./courseLibrary";
import { createDrillLibrary } from "./drillLibrary";
import { createDrillAssignments } from "./drillAssignments";
import { createDrillResults } from "./drillResults";
import { createEventRepository } from "./eventRepository";
import { createOfficialRoundRepository } from "./officialRoundRepository";
import { createPracticeRepository } from "./practiceRepository";
import { createRankingPublicationStore } from "./rankingPublicationStore";
import { createSeasonExportService } from "./seasonExport";
import { demoTeamId } from "../../application/identity/repository";

export function initializeDemoClient(environment: DemoEnvironment) {
  const config = parseDemoEnvironment(environment);
  if (!config.success) {
    throw new Error("The Firebase emulator configuration is required.");
  }
  return initializeFirebaseClient(config.data);
}

function initializeFirebaseClient(config: FirebaseEnvironment) {
  const isBrowser = typeof window !== "undefined";
  const origin = isBrowser ? window.location.origin : undefined;
  const isEmulator = config.VITE_FIREBASE_MODE === "emulator";
  if (!isEmulator && origin !== config.VITE_FIREBASE_APP_ORIGIN) {
    throw new Error("Open Redhawks Golf at its configured address.");
  }
  const preview = isEmulator ? getDevicePreviewEndpoint(config, origin) : null;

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
  const auth = initializeAuth(app, {
    persistence,
  });
  if (isEmulator) {
    connectAuthEmulator(auth, preview?.origin ?? "http://127.0.0.1:9099", {
      disableWarnings: true,
    });
  }

  const db = initializeFirestore(app, {
    localCache: memoryLocalCache(),
    ...(preview ? { host: preview.host, ssl: true } : {}),
    // Work around delayed WebKit Listen responses in the local browser workflow.
    ...(isEmulator && isBrowser
      ? {
          experimentalForceLongPolling: true,
          experimentalLongPollingOptions: { timeoutSeconds: 5 },
        }
      : {}),
  });
  if (isEmulator && !preview) connectFirestoreEmulator(db, "127.0.0.1", 8080);

  return { app, auth, db };
}

export function initializeFirebaseServices(environment: FirebaseEnvironment) {
  const { auth, db } = initializeFirebaseClient(environment);
  return {
    auth: createAuthService(auth),
    repository: createIdentityRepository(db),
    courses: createCourseLibrary(db, demoTeamId),
    drills: createDrillLibrary(db, demoTeamId),
    assignments: createDrillAssignments(db, demoTeamId),
    drillResults: createDrillResults(db, demoTeamId),
    practice: createPracticeRepository(db, demoTeamId),
    events: createEventRepository(db, demoTeamId),
    official: createOfficialRoundRepository(db, demoTeamId),
    ranking: createRankingPublicationStore(db, demoTeamId),
    seasonExport: createSeasonExportService(db, demoTeamId),
  };
}
