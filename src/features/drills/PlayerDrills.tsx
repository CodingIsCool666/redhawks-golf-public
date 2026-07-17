import { useState, type ReactNode } from "react";
import {
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useParams,
} from "react-router-dom";
import { assignmentIdSchema } from "../../domain/golf/drillAssignment";
import { drillResultIdSchema } from "../../domain/golf/drillResult";
import { documentIdSchema } from "../../domain/golf/values";
import { PlayerDrillDetail, PlayerSessionDetail } from "./PlayerDrillDetails";
import {
  PlayerAssignmentInbox,
  PlayerDrillDirectory,
  PlayerDrillSessions,
} from "./PlayerDrillLists";
import {
  playerDrillLibraryPath,
  playerPracticePath,
  playerSessionListPath,
} from "./playerDrillPaths";
import type { PlayerPracticeServices } from "./playerDrillWorkspace";
import "./assignmentWorkspace.css";
import "./drillLibrary.css";
import "./practiceNavigation.css";
import "./playerPractice.css";

export function PlayerDrills(services: PlayerPracticeServices) {
  const [librarySearch, setLibrarySearch] = useState("");

  return (
    <Routes>
      <Route
        index
        element={
          <PracticeBrowse season={services.season.name}>
            <PlayerAssignmentInbox {...services} />
          </PracticeBrowse>
        }
      />
      <Route
        path="library"
        element={
          <PracticeBrowse season={services.season.name}>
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
          <PracticeBrowse season={services.season.name}>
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

function PracticeBrowse({
  children,
  season,
}: {
  children: ReactNode;
  season: string;
}) {
  const { state }: { state: unknown } = useLocation();
  const removed =
    state &&
    typeof state === "object" &&
    "removed" in state &&
    state.removed === true;
  return (
    <>
      <header className="practice-hub-heading">
        <h1>Practice</h1>
        <p>{season}</p>
      </header>
      <nav className="practice-view-nav" aria-label="Practice views">
        <NavLink to={playerPracticePath} end>
          Assignments
        </NavLink>
        <NavLink to={playerDrillLibraryPath} end>
          Drill library
        </NavLink>
        <NavLink to={playerSessionListPath} end>
          Sessions
        </NavLink>
      </nav>
      {removed && (
        <p className="assignment-result" role="status">
          Session removed.
        </p>
      )}
      {children}
    </>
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
