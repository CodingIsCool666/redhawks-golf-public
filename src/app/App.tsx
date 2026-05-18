import { Route, Routes } from "react-router-dom";
import type { DrillAssignments } from "../application/golf/assignments";
import type { DrillResults } from "../application/golf/drillResults";
import type { DrillLibrary } from "../application/golf/drills";
import type { RankingPublicationStore } from "../application/golf/rankingPublisher";
import type { SeasonExportService } from "../application/golf/seasonExport";
import type {
  CourseLibrary,
  EventRepository,
  OfficialRoundRepository,
  PracticeRepository,
} from "../application/golf/repositories";
import type { IdentityRepository } from "../application/identity/repository";
import { IdentityRoutes } from "../features/identity/IdentityRoutes";
import type { AuthService } from "../infrastructure/firebase/authService";
import { PreviewApp } from "./PreviewApp";

export function App({
  auth,
  repository,
  courses,
  drills,
  assignments,
  drillResults,
  practice,
  events,
  official,
  ranking,
  seasonExport,
}: {
  auth: AuthService;
  repository: IdentityRepository;
  courses: CourseLibrary;
  drills: DrillLibrary;
  assignments: DrillAssignments;
  drillResults: DrillResults;
  practice: PracticeRepository;
  events: EventRepository;
  official: OfficialRoundRepository;
  ranking: RankingPublicationStore;
  seasonExport: SeasonExportService;
}) {
  return (
    <Routes>
      <Route path="/preview/*" element={<PreviewApp />} />
      <Route
        path="*"
        element={
          <IdentityRoutes
            auth={auth}
            repository={repository}
            courses={courses}
            drills={drills}
            assignments={assignments}
            drillResults={drillResults}
            practice={practice}
            events={events}
            official={official}
            ranking={ranking}
            seasonExport={seasonExport}
          />
        }
      />
    </Routes>
  );
}
