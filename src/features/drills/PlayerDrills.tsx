import { lazy, useState } from "react";
import { Navigate, Route, Routes, useParams } from "react-router-dom";
import { assignmentIdSchema } from "../../domain/golf/drillAssignment";
import { drillResultIdSchema } from "../../domain/golf/drillResult";
import { documentIdSchema } from "../../domain/golf/values";
import { PlayerDrillDetail, PlayerSessionDetail } from "./PlayerDrillDetails";
import {
  PlayerAssignmentInbox,
  PlayerDrillDirectory,
  PlayerDrillSessions,
} from "./PlayerDrillLists";
import { PracticeBrowse } from "./PlayerPracticePresentation";
import { playerPracticePath, playerSessionListPath } from "./playerDrillPaths";
import { TourGuide } from "./TourGuide";
import type { PlayerPracticeServices } from "./playerDrillWorkspace";
import "./assignmentWorkspace.css";

const SwingReview = lazy(() => import("../swing/SwingReview"));

export function PlayerDrills(services: PlayerPracticeServices) {
  const [librarySearch, setLibrarySearch] = useState("");

  return (
    <Routes>
      <Route
        path="swing"
        element={<SwingReview practicePath={playerPracticePath} />}
      />
      <Route
        path="tour"
        element={<TourGuide practicePath={playerPracticePath} />}
      />
      <Route
        index
        element={
          <PracticeBrowse
            season={services.season.name}
            practicePath={playerPracticePath}
          >
            <PlayerAssignmentInbox {...services}>
              <PlayerDrillDirectory
                {...services}
                onSearchChange={setLibrarySearch}
              />
            </PlayerAssignmentInbox>
          </PracticeBrowse>
        }
      />
      <Route
        path="library"
        element={
          <PracticeBrowse
            season={services.season.name}
            practicePath={playerPracticePath}
          >
            <PlayerDrillDirectory
              {...services}
              search={librarySearch}
              onSearchChange={setLibrarySearch}
            />
          </PracticeBrowse>
        }
      />
      <Route
        path="sessions"
        element={
          <PracticeBrowse
            season={services.season.name}
            practicePath={playerPracticePath}
          >
            <PlayerDrillSessions {...services} />
          </PracticeBrowse>
        }
      />
      <Route
        path="library/:id"
        element={<DrillRoute {...services} kind="library" />}
      />
      <Route
        path="assignments/:id"
        element={<DrillRoute {...services} kind="assignment" />}
      />
      <Route
        path="sessions/:id"
        element={<PlayerSessionRoute {...services} />}
      />
      <Route path="*" element={<Navigate to={playerPracticePath} replace />} />
    </Routes>
  );
}

function DrillRoute({
  kind,
  ...services
}: PlayerPracticeServices & { kind: "library" | "assignment" }) {
  const { id } = useParams();
  const result = (
    kind === "library" ? documentIdSchema : assignmentIdSchema
  ).safeParse(id);
  return result.success ? (
    <PlayerDrillDetail
      {...services}
      key={result.data}
      id={result.data}
      kind={kind}
    />
  ) : (
    <Navigate to={playerPracticePath} replace />
  );
}

function PlayerSessionRoute(services: PlayerPracticeServices) {
  const result = drillResultIdSchema.safeParse(useParams().id);
  return result.success ? (
    <PlayerSessionDetail {...services} key={result.data} id={result.data} />
  ) : (
    <Navigate to={playerSessionListPath} replace />
  );
}
