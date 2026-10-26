import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import {
  CoachOverview,
  CoachPlayer,
  CoachPlayers,
} from "../features/preview/CoachPreview";
import { MissingPage } from "../features/preview/MissingPage";
import {
  PlayerHome,
  PlayerRounds,
  SampleCalendar,
  SampleScorecard,
} from "../features/preview/PlayerPreview";
import { WorkspaceLayout } from "./WorkspaceLayout";
import "../features/practice/practice.css";

const PracticePreview = lazy(() =>
  import("../features/preview/PracticePreview").then(({ PracticePreview }) => ({
    default: PracticePreview,
  })),
);
const SampleStats = lazy(() => import("../features/preview/SampleStats"));
const SampleTeam = lazy(() => import("../features/preview/SampleTeam"));

export function PreviewApp() {
  return (
    <Routes>
      <Route index element={<Navigate to="player/home" replace />} />
      <Route path="player" element={<WorkspaceLayout role="player" />}>
        <Route index element={<Navigate to="home" replace />} />
        <Route path="home" element={<PlayerHome />} />
        <Route path="schedule" element={<SampleCalendar />} />
        <Route
          path="practice/*"
          element={
            <Suspense fallback={<p role="status">Opening Practice…</p>}>
              <PracticePreview />
            </Suspense>
          }
        />
        <Route path="rounds" element={<PlayerRounds />} />
        <Route
          path="rounds/:roundId"
          element={<SampleScorecard role="player" />}
        />
        <Route
          path="stats"
          element={
            <Suspense fallback={<p role="status">Opening Stats…</p>}>
              <SampleStats />
            </Suspense>
          }
        />
        <Route
          path="team"
          element={
            <Suspense fallback={<p role="status">Opening Team…</p>}>
              <SampleTeam />
            </Suspense>
          }
        />
        <Route path="*" element={<MissingPage />} />
      </Route>
      <Route path="coach" element={<WorkspaceLayout role="coach" />}>
        <Route index element={<Navigate to="overview" replace />} />
        <Route path="overview" element={<CoachOverview />} />
        <Route path="players" element={<CoachPlayers />} />
        <Route path="players/:playerId" element={<CoachPlayer />} />
        <Route
          path="rounds/:roundId"
          element={<SampleScorecard role="coach" />}
        />
        <Route
          path="*"
          element={
            <MissingPage
              to="/preview/coach/overview"
              label="Go to coach overview"
            />
          }
        />
      </Route>
      <Route
        path="*"
        element={
          <main className="workspace-content">
            <MissingPage />
          </main>
        }
      />
    </Routes>
  );
}
