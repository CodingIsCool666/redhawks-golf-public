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
} from "./demoEnvironment";
import type { DemoEnvironment } from "./demoEnvironment";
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

  const isBrowser = typeof window !== "undefined";
  const preview = getDevicePreviewEndpoint(
    config.data,
    isBrowser ? window.location.origin : undefined,
  );
  const app = initializeApp({
    projectId: config.data.VITE_FIREBASE_PROJECT_ID,
    apiKey: "emulator-only",
  });

  const persistence = isStandaloneDisplay()
    ? [indexedDBLocalPersistence, browserSessionPersistence]
    : isBrowser
      ? browserSessionPersistence
      : inMemoryPersistence;
  const auth = initializeAuth(app, {
    persistence,
  });
  connectAuthEmulator(auth, preview?.origin ?? "http://127.0.0.1:9099", {
    disableWarnings: true,
  });

  const db = initializeFirestore(app, {
    localCache: memoryLocalCache(),
    ...(preview ? { host: preview.host, ssl: true } : {}),
    // Work around delayed WebKit Listen responses in the local browser workflow.
    ...(isBrowser
      ? {
          experimentalForceLongPolling: true,
          experimentalLongPollingOptions: { timeoutSeconds: 5 },
        }
      : {}),
  });
  if (!preview) connectFirestoreEmulator(db, "127.0.0.1", 8080);

  return { app, auth, db };
}

export function initializeDemoServices(environment: DemoEnvironment) {
  const { auth, db } = initializeDemoClient(environment);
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
