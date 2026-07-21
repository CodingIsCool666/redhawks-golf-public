import {
  connectFirestoreEmulator,
  initializeFirestore,
  memoryLocalCache,
} from "firebase/firestore";
import { initializeFirebaseAuth } from "./firebaseAuthClient";
import {
  parseDemoEnvironment,
  type DemoEnvironment,
} from "./firebaseEnvironment";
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

type FirebaseConnection = Pick<
  ReturnType<typeof initializeFirebaseAuth>,
  "app" | "isEmulator" | "preview"
>;

export function initializeDemoClient(environment: DemoEnvironment) {
  const config = parseDemoEnvironment(environment);
  if (!config.success) {
    throw new Error("The Firebase emulator configuration is required.");
  }
  const connection = initializeFirebaseAuth(config.data);
  return {
    app: connection.app,
    auth: connection.auth,
    db: initializeFirebaseDatabase(connection),
  };
}

function initializeFirebaseDatabase({
  app,
  isEmulator,
  preview,
}: FirebaseConnection) {
  const db = initializeFirestore(app, {
    localCache: memoryLocalCache(),
    ...(preview ? { host: preview.host, ssl: true } : {}),
    // Work around delayed WebKit Listen responses in the local browser workflow.
    ...(isEmulator && typeof window !== "undefined"
      ? {
          experimentalForceLongPolling: true,
          experimentalLongPollingOptions: { timeoutSeconds: 5 },
        }
      : {}),
  });
  if (isEmulator && !preview) connectFirestoreEmulator(db, "127.0.0.1", 8080);

  return db;
}

export function initializeFirebaseRepositories(connection: FirebaseConnection) {
  const db = initializeFirebaseDatabase(connection);
  return {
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
