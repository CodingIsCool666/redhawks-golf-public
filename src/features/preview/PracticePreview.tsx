import { ArrowLeft, ChevronRight } from "lucide-react";
import { lazy, useState } from "react";
import {
  Link,
  Outlet,
  Route,
  Routes,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { DrillDirectory, PracticeSkills } from "../drills/DrillDirectory";
import { libraryReturnPath } from "../drills/playerDrillPaths";
import {
  LibraryActions,
  PlayerDrillGuide,
  PracticeAssignmentCard,
  PracticeBrowse,
} from "../drills/PlayerPracticePresentation";
import { formatDrillTarget } from "../drills/assignmentPresentation";
import { drillCategoryLabels } from "../drills/drillPresentation";
import { TourGuide } from "../drills/TourGuide";
import { MissingPage } from "./MissingPage";
import { PageHeading } from "./PageHeading";
import { formatSampleDate, sampleSeason } from "./sampleData";
import {
  sampleAssignment,
  sampleAssignmentPath,
  sampleDrillPath,
  sampleDrills,
  sampleLibraryPath,
  samplePracticePath,
  samplePracticeSessions,
  sampleSessionsPath,
} from "./samplePractice";
import "../drills/assignmentWorkspace.css";

const SwingReview = lazy(() => import("../swing/SwingReview"));

export function PracticePreview() {
  const [search, setSearch] = useState("");
  return (
    <Routes>
      <Route
        path="swing"
        element={<SwingReview practicePath={samplePracticePath} />}
      />
      <Route
        path="tour"
        element={<TourGuide practicePath={samplePracticePath} />}
      />
      <Route
        element={
          <PracticeBrowse
            practicePath={samplePracticePath}
            season={
              <>
                {sampleSeason}
                <span className="sample-context-label"> · Sample data</span>
              </>
            }
          >
            <Outlet />
          </PracticeBrowse>
        }
      >
        <Route
          index
          element={
            <>
              <SampleAssignments />
              <PracticeSkills
                drills={sampleDrills}
                complete
                libraryPath={sampleLibraryPath}
                onSearchChange={setSearch}
              />
            </>
          }
        />
        <Route
          path="library"
          element={
            <DrillDirectory
              drills={sampleDrills}
              complete
              search={search}
              onSearchChange={setSearch}
              drillPath={sampleDrillPath}
            />
          }
        />
        <Route path="sessions" element={<SampleSessions />} />
      </Route>
      <Route path="assignments/:id" element={<SampleDrill assigned />} />
      <Route path="library/:id" element={<SampleDrill />} />
      <Route path="sessions/:id" element={<SampleSession />} />
      <Route
        path="*"
        element={
          <MissingPage to={samplePracticePath} label="Back to Practice" />
        }
      />
    </Routes>
  );
}

function SampleAssignments() {
  return (
    <section className="player-practice-view" aria-label="My assignments">
      <section aria-labelledby="sample-assignments-title">
        <h2 id="sample-assignments-title">From your coach</h2>
        <ul className="practice-assignment-grid">
          <li>
            <PracticeAssignmentCard
              assignment={sampleAssignment}
              to={sampleAssignmentPath}
            />
          </li>
        </ul>
      </section>
    </section>
  );
}

function SampleDrill({ assigned = false }: { assigned?: boolean }) {
  const { id } = useParams();
  const [params] = useSearchParams();
  const back = assigned
    ? samplePracticePath
    : libraryReturnPath(sampleLibraryPath, params);
  const backLabel = assigned ? "Assignments" : "Drill library";
  const drill = sampleDrills.find((entry) => entry.id === id);
  const hasAssignment = drill?.id === sampleAssignment.protocol.id;
  if (!drill || (assigned && drill.id !== sampleAssignment.protocol.id)) {
    return (
      <MissingPage
        title="Drill unavailable"
        message="There’s no sample drill at this address."
        to={back}
        label={`Back to ${backLabel.toLowerCase()}`}
      />
    );
  }
  return (
    <>
      <Link className="back-link" to={back}>
        <ArrowLeft size={16} aria-hidden="true" /> {backLabel}
      </Link>
      <PageHeading
        title={drill.title}
        context={
          assigned
            ? "Coach assignment · " + drillCategoryLabels[drill.category]
            : drillCategoryLabels[drill.category]
        }
        action={
          assigned ? (
            <Link className="button button-primary" to="/login">
              Sign in to log a session
            </Link>
          ) : (
            <LibraryActions
              assignmentPath={hasAssignment ? sampleAssignmentPath : null}
            >
              <Link
                className={
                  hasAssignment
                    ? "button button-secondary"
                    : "button button-primary"
                }
                to="/login"
              >
                Sign in for voluntary practice
              </Link>
            </LibraryActions>
          )
        }
      />
      <dl className="assignment-facts player-drill-facts">
        <div>
          <dt>Target</dt>
          <dd>
            {formatDrillTarget(assigned ? sampleAssignment : drill, drill)}
          </dd>
        </div>
        {assigned && (
          <>
            <div>
              <dt>Due</dt>
              <dd>
                <time dateTime={sampleAssignment.dueOn}>
                  {formatSampleDate(sampleAssignment.dueOn)}
                </time>
              </dd>
            </div>
            <div>
              <dt>Sessions complete</dt>
              <dd>
                {samplePracticeSessions.length} of{" "}
                {sampleAssignment.requiredSessions}
              </dd>
            </div>
          </>
        )}
        {drill.estimatedMinutes !== null && (
          <div>
            <dt>Est. per session</dt>
            <dd>{drill.estimatedMinutes} min</dd>
          </div>
        )}
      </dl>
      <PlayerDrillGuide protocol={drill} />
    </>
  );
}

function SampleSessions() {
  return (
    <section className="player-practice-view" aria-label="My sessions">
      <ul className="player-practice-list">
        {samplePracticeSessions.map((session) => (
          <li key={session.id}>
            <Link to={`${sampleSessionsPath}/${session.id}`}>
              <span>
                <strong>{sampleAssignment.title}</strong>
                <small>
                  <time dateTime={session.playedOn}>
                    {formatSampleDate(session.playedOn)}
                  </time>{" "}
                  · Assigned
                </small>
              </span>
              <span className="player-practice-row-score">
                {session.strokes} strokes
              </span>
              <ChevronRight size={17} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SampleSession() {
  const { id } = useParams();
  const session = samplePracticeSessions.find((entry) => entry.id === id);
  if (!session) {
    return (
      <MissingPage
        title="Session unavailable"
        message="There’s no sample session at this address."
        to={sampleSessionsPath}
        label="Back to sessions"
      />
    );
  }
  const target = sampleAssignment.targetStrokes;
  return (
    <>
      <Link className="back-link" to={sampleSessionsPath}>
        <ArrowLeft size={16} aria-hidden="true" /> Sessions
      </Link>
      <PageHeading
        title={sampleAssignment.title}
        context={"Coach assignment · " + formatSampleDate(session.playedOn)}
      />
      <dl className="assignment-facts player-drill-facts">
        <div>
          <dt>Result</dt>
          <dd>{session.strokes} strokes</dd>
        </div>
        {target !== null && (
          <div>
            <dt>{session.strokes <= target ? "Target met" : "Above target"}</dt>
            <dd>
              {formatDrillTarget(sampleAssignment, sampleAssignment.protocol)}
            </dd>
          </div>
        )}
      </dl>
      <Link className="button button-secondary" to={sampleAssignmentPath}>
        View assignment <ChevronRight size={17} aria-hidden="true" />
      </Link>
    </>
  );
}
