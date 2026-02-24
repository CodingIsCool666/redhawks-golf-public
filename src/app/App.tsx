import { Route, Routes } from "react-router-dom";
import type { DrillAssignments } from "../application/golf/assignments";
import type { DrillLibrary } from "../application/golf/drills";
import type { RankingPublicationStore } from "../application/golf/rankingPublisher";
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
  practice,
  events,
  official,
  ranking,
}: {
  auth: AuthService;
  repository: IdentityRepository;
  courses: CourseLibrary;
  drills: DrillLibrary;
  assignments: DrillAssignments;
  practice: PracticeRepository;
  events: EventRepository;
  official: OfficialRoundRepository;
  ranking: RankingPublicationStore;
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
            practice={practice}
            events={events}
            official={official}
            ranking={ranking}
          />
        }
      />
    </Routes>
  );
}
