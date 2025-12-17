import { Route, Routes } from "react-router-dom";
import type {
  CourseLibrary,
  EventRepository,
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
  practice,
  events,
}: {
  auth: AuthService;
  repository: IdentityRepository;
  courses: CourseLibrary;
  practice: PracticeRepository;
  events: EventRepository;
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
            practice={practice}
            events={events}
          />
        }
      />
    </Routes>
  );
}
