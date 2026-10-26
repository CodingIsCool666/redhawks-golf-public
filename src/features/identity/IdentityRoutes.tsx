import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  ChartNoAxesColumnIncreasing,
  ClipboardList,
  House,
  Settings,
  Target,
  UsersRound,
} from "lucide-react";
import { lazy, Suspense, use, useEffect, useState } from "react";
import {
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { useWorkspaceNavigation } from "../../app/useWorkspaceNavigation";
import type { DrillLibrary } from "../../application/golf/drills";
import type { DrillAssignments } from "../../application/golf/assignments";
import type { DrillResults } from "../../application/golf/drillResults";
import type {
  CourseLibrary,
  EventRepository,
  OfficialRoundRepository,
  PracticeRepository,
} from "../../application/golf/repositories";
import type { IdentityRepository } from "../../application/identity/repository";
import type { RankingPublicationStore } from "../../application/golf/rankingPublisher";
import {
  officialRoundIdSchema,
  practiceIdSchema,
} from "../../domain/golf/values";
import type { Member } from "../../domain/identity/schemas";
import { CourseWorkspace } from "../courses/CourseWorkspace";
import { isCoachAssignmentPath } from "../drills/assignmentPaths";
import {
  isPlayerDrillPath,
  playerPracticePath,
} from "../drills/playerDrillPaths";
import { isCoachEventPath } from "../events/eventPaths";
import {
  coachPlayerRoute,
  coachPlayerPracticeRoute,
  coachPlayersPath,
  isCoachPlayerPath,
} from "../practice/coachPlayerPaths";
import type {
  AuthService,
  AuthSession,
} from "../../infrastructure/firebase/authService";
import { ApplicantAccess } from "./ApplicantAccess";
import { AccountForm, SignOutButton, VerifyEmail } from "./AuthScreens";
import { CoachMembers } from "./CoachMembers";
import { DeviceSettings } from "./DeviceSettings";
import { SeasonExportPanel } from "./SeasonExportPanel";
import type { SeasonExportService } from "../../application/golf/seasonExport";
import { IdentityFrame } from "./IdentityFrame";
import { PlayerSignOut } from "./PlayerSignOut";
import { useIdentityRecord } from "./useIdentityRecord";

type SessionState =
  | { status: "loading" | "unavailable" }
  | { status: "ready"; session: AuthSession | null };

export type TeamRepositories = {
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
};
const PracticeRoutes = lazy(async () => ({
  default: (await import("../practice/PracticeRoutes")).PracticeRoutes,
}));
const CoachPerformance = lazy(async () => ({
  default: (await import("../practice/CoachPerformance")).CoachPerformance,
}));
const CoachEvents = lazy(async () => ({
  default: (await import("../events/CoachEvents")).CoachEvents,
}));
const CoachRankingPreview = lazy(async () => ({
  default: (await import("../rankings/CoachRankingPreview"))
    .CoachRankingPreview,
}));
const CoachDrillLibrary = lazy(async () => ({
  default: (await import("../drills/CoachDrillLibrary")).CoachDrillLibrary,
}));
const TourGuide = lazy(async () => ({
  default: (await import("../drills/TourGuide")).TourGuide,
}));
const CoachAssignments = lazy(async () => ({
  default: (await import("../drills/CoachAssignments")).CoachAssignments,
}));
const CoachSeasons = lazy(async () => ({
  default: (await import("./CoachSeasons")).CoachSeasons,
}));
const memberPaths = new Set([
  "/player/home",
  "/player/schedule",
  "/player/rounds",
  "/player/rounds/new",
  "/player/stats",
  "/player/team",
  "/player/settings",
  "/coach/overview",
  "/coach/rankings",
  "/coach/events",
  "/coach/practice",
  "/coach/practice/tour",
  "/coach/members",
  "/coach/courses",
  "/coach/settings",
  "/coach/settings/seasons",
]);

function isMemberPath(path: unknown): path is string {
  return (
    typeof path === "string" &&
    (memberPaths.has(path) ||
      (path.startsWith("/player/rounds/") &&
        (practiceIdSchema.safeParse(path.slice("/player/rounds/".length))
          .success ||
          officialRoundIdSchema.safeParse(path.slice("/player/rounds/".length))
            .success)) ||
      isCoachEventPath(path) ||
      isCoachAssignmentPath(path) ||
      isCoachPlayerPath(path) ||
      isPlayerDrillPath(path))
  );
}

export function IdentityRoutes({
  auth,
  loadTeamRepositories,
}: {
  auth: AuthService;
  loadTeamRepositories: () => Promise<TeamRepositories>;
}) {
  const [state, setState] = useState<SessionState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const location = useLocation();
  const previous: unknown = location.state;
  const remembered =
    previous && typeof previous === "object" && "returnTo" in previous
      ? previous.returnTo
      : undefined;
  const returnTo = isMemberPath(location.pathname)
    ? location.pathname
    : isMemberPath(remembered)
      ? remembered
      : undefined;

  useEffect(
    () =>
      auth.watch(
        (session) => setState({ status: "ready", session }),
        () => setState({ status: "unavailable" }),
      ),
    [auth, attempt],
  );

  if (state.status === "loading")
    return (
      <IdentityFrame title="Checking sign-in">
        <p role="status">Loading…</p>
      </IdentityFrame>
    );
  if (state.status !== "ready") {
    return (
      <IdentityFrame title="Sign-in unavailable">
        <p className="identity-copy">Check your connection and try again.</p>
        <button
          className="button button-primary"
          onClick={() => {
            setState({ status: "loading" });
            setAttempt((value) => value + 1);
          }}
        >
          Try again
        </button>
        {import.meta.env.MODE === "emulator" && (
          <Link className="text-link" to="/preview/player/home">
            View sample app
          </Link>
        )}
      </IdentityFrame>
    );
  }
  if (!state.session) {
    return (
      <Routes>
        <Route
          path="/login"
          element={<AccountForm auth={auth} mode="login" key="login" />}
        />
        <Route
          path="/register"
          element={<AccountForm auth={auth} mode="register" key="register" />}
        />
        <Route
          path="/forgot-password"
          element={<AccountForm auth={auth} mode="reset" key="reset" />}
        />
        <Route
          path="*"
          element={<Navigate to="/login" replace state={{ returnTo }} />}
        />
      </Routes>
    );
  }
  if (!state.session.emailVerified) {
    return location.pathname === "/verify-email" ? (
      <VerifyEmail auth={auth} />
    ) : (
      <Navigate to="/verify-email" replace state={{ returnTo }} />
    );
  }
  return (
    <Suspense fallback={<CheckingTeamAccess />}>
      <VerifiedAccess
        key={state.session.uid}
        uid={state.session.uid}
        email={state.session.email}
        returnTo={returnTo}
        auth={auth}
        loadTeamRepositories={loadTeamRepositories}
      />
    </Suspense>
  );
}

function CheckingTeamAccess() {
  return (
    <IdentityFrame title="Checking team access">
      <p role="status">Loading…</p>
    </IdentityFrame>
  );
}

function VerifiedAccess({
  email,
  uid,
  returnTo,
  auth,
  loadTeamRepositories,
}: {
  uid: string;
  email: string | null;
  returnTo: string | undefined;
  auth: AuthService;
  loadTeamRepositories: () => Promise<TeamRepositories>;
}) {
  const repositories = use(loadTeamRepositories());
  const { repository } = repositories;
  const { state, lastReady, hasConfirmation, retry } = useIdentityRecord(
    uid,
    repository.watchMember,
  );
  const [error, setError] = useState("");
  const [deviceDrafts, setDeviceDrafts] = useState<
    "checking" | "available" | "empty" | "error"
  >("checking");
  const localOnly = state.status !== "ready";
  const findOfflineDraft = state.status === "unavailable" && !hasConfirmation;
  useEffect(() => {
    if (!findOfflineDraft) return;
    let current = true;
    void import("../practice/practiceDrafts")
      .then(({ practiceDrafts }) => practiceDrafts(uid).hasSavedDraft())
      .then(
        (exists) => {
          if (current) setDeviceDrafts(exists ? "available" : "empty");
        },
        () => {
          if (current) setDeviceDrafts("error");
        },
      );
    return () => {
      current = false;
    };
  }, [findOfflineDraft, uid]);
  const confirmed =
    state.status === "ready"
      ? state.value
      : lastReady?.role === "player"
        ? lastReady
        : null;
  const member: Pick<Member, "uid" | "role"> | null =
    confirmed?.uid === uid && confirmed.status === "active"
      ? confirmed
      : findOfflineDraft && deviceDrafts === "available"
        ? { uid, role: "player" }
        : null;
  if (member) {
    return (
      <AuthorizedWorkspace
        {...repositories}
        key={member.role}
        member={member}
        returnTo={returnTo}
        auth={auth}
        localOnly={localOnly}
      />
    );
  }
  if (state.status === "loading") return <CheckingTeamAccess />;
  if (state.status === "unavailable") {
    if (findOfflineDraft && deviceDrafts === "checking")
      return (
        <IdentityFrame title="Checking saved drafts">
          <p role="status">Looking for rounds saved on this device…</p>
        </IdentityFrame>
      );
    return (
      <IdentityFrame title="Team access unavailable">
        <p className="identity-copy">
          {findOfflineDraft && deviceDrafts === "error"
            ? "The drafts on this device couldn’t be opened."
            : "Connect to the team to check your membership."}
        </p>
        {error && (
          <p className="identity-error" role="alert">
            {error}
          </p>
        )}
        <div className="identity-actions">
          <button className="button button-primary" onClick={retry}>
            Try again
          </button>
          <SignOutButton
            auth={auth}
            onError={() => setError("Sign-out failed. Try again.")}
          />
        </div>
      </IdentityFrame>
    );
  }
  return (
    <ApplicantAccess
      email={email}
      uid={uid}
      revoked={state.value?.status === "revoked"}
      repository={repository}
      auth={auth}
    />
  );
}

function AuthorizedWorkspace({
  member,
  returnTo,
  repository,
  auth,
  courses,
  drills,
  assignments,
  drillResults,
  practice,
  events,
  official,
  ranking,
  seasonExport,
  localOnly,
}: {
  member: Pick<Member, "uid" | "role">;
  returnTo: string | undefined;
  repository: IdentityRepository;
  auth: AuthService;
  courses: CourseLibrary;
  drills: DrillLibrary;
  assignments: DrillAssignments;
  drillResults: DrillResults;
  practice: PracticeRepository;
  events: EventRepository;
  official: OfficialRoundRepository;
  ranking: RankingPublicationStore;
  seasonExport: SeasonExportService;
  localOnly: boolean;
}) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: 15_000 } },
      }),
  );
  const [error, setError] = useState("");
  const { pathname } = useLocation();
  useWorkspaceNavigation();
  const isEntering = pathname.startsWith("/player/rounds/");
  const isCoach = member.role === "coach";
  const home = isCoach ? "/coach/overview" : "/player/home";
  const settings = isCoach ? "/coach/settings" : "/player/settings";
  const known = returnTo?.startsWith(isCoach ? "/coach/" : "/player/")
    ? returnTo
    : undefined;
  useEffect(() => () => queryClient.clear(), [queryClient]);

  function denied() {
    return (
      <section className="standalone-status">
        <h1>{isCoach ? "Player access required" : "Coach access required"}</h1>
        <p>This page is available to {isCoach ? "players" : "coaches"}.</p>
        <Link className="button button-primary" to={home}>
          Return to team home
        </Link>
      </section>
    );
  }

  const performance = isCoach ? (
    <Suspense fallback={<p role="status">Opening player performance…</p>}>
      <CoachPerformance
        uid={member.uid}
        identity={repository}
        rounds={practice}
        official={official}
        events={events}
        drillResults={drillResults}
      />
    </Suspense>
  ) : (
    denied()
  );

  return (
    <QueryClientProvider client={queryClient}>
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      <header className="workspace-header">
        <div className="header-inner">
          <Link className="brand" to={home}>
            <img src="/icons/icon-192.png" width="40" height="40" alt="" />
            <span>Redhawks Golf</span>
          </Link>
          <div className="header-actions workspace-account-actions">
            {!isEntering && (
              <NavLink
                className="button button-secondary device-settings-link"
                to={settings}
                aria-label="Settings"
                title="Settings"
              >
                <Settings size={18} aria-hidden="true" />
              </NavLink>
            )}
            {isCoach ? (
              <SignOutButton
                auth={auth}
                onError={() => setError("Sign-out failed. Try again.")}
              />
            ) : (
              <PlayerSignOut
                uid={member.uid}
                auth={auth}
                onError={() => setError("Sign-out failed. Try again.")}
              />
            )}
          </div>
        </div>
        {isCoach ? (
          <nav
            className="workspace-subnav coach-navigation"
            aria-label="Coach workspace"
          >
            <Link
              to="/coach/overview"
              className="nav-link"
              aria-current={
                pathname === "/coach/overview" ||
                pathname === "/coach/rankings" ||
                isCoachPlayerPath(pathname)
                  ? "page"
                  : undefined
              }
            >
              Performance
            </Link>
            <NavLink to="/coach/practice" className="nav-link">
              Practice
            </NavLink>
            <NavLink to="/coach/events" className="nav-link">
              Events
            </NavLink>
            <NavLink to="/coach/members" className="nav-link">
              Team access
            </NavLink>
            <NavLink to="/coach/courses" className="nav-link">
              Course library
            </NavLink>
          </nav>
        ) : (
          <nav
            className="workspace-subnav player-navigation"
            aria-label="Player workspace"
            data-entry={isEntering ? "true" : undefined}
          >
            <Link
              to="/player/home"
              className="nav-link"
              aria-current={
                pathname === "/player/home" || pathname === "/player/schedule"
                  ? "page"
                  : undefined
              }
            >
              <House size={18} aria-hidden="true" />
              Home
            </Link>
            <NavLink to={playerPracticePath} className="nav-link">
              <Target size={18} aria-hidden="true" /> Practice
            </NavLink>
            <NavLink to="/player/rounds" className="nav-link">
              <ClipboardList size={18} aria-hidden="true" />
              Rounds
            </NavLink>
            <NavLink to="/player/stats" className="nav-link">
              <ChartNoAxesColumnIncreasing size={18} aria-hidden="true" />
              Stats
            </NavLink>
            <NavLink to="/player/team" className="nav-link">
              <UsersRound size={18} aria-hidden="true" />
              Team
            </NavLink>
          </nav>
        )}
      </header>
      <main
        className={
          isCoach ? "workspace-content" : "workspace-content player-content"
        }
        id="main-content"
        tabIndex={-1}
      >
        {error && (
          <p className="identity-error" role="alert">
            {error}
          </p>
        )}
        <Routes>
          <Route
            path="/coach/settings"
            element={
              isCoach ? (
                <DeviceSettings
                  role="coach"
                  dataExport={
                    <SeasonExportPanel
                      uid={member.uid}
                      role="coach"
                      connected={!localOnly}
                      service={seasonExport}
                    />
                  }
                />
              ) : (
                denied()
              )
            }
          />
          <Route
            path="/coach/settings/seasons"
            element={
              isCoach ? (
                <Suspense fallback={<p role="status">Opening seasons…</p>}>
                  <CoachSeasons uid={member.uid} identity={repository} />
                </Suspense>
              ) : (
                denied()
              )
            }
          />
          <Route
            path="/player/*"
            element={
              isCoach ? (
                denied()
              ) : (
                <Suspense
                  fallback={<p role="status">Opening your workspace…</p>}
                >
                  <PracticeRoutes
                    uid={member.uid}
                    identity={repository}
                    courses={courses}
                    drills={drills}
                    assignments={assignments}
                    drillResults={drillResults}
                    practice={practice}
                    official={official}
                    events={events}
                    ranking={ranking}
                    seasonExport={seasonExport}
                    localOnly={localOnly}
                  />
                </Suspense>
              )
            }
          />
          <Route path="/coach/overview" element={performance} />
          <Route path={coachPlayersPath} element={performance} />
          <Route path={coachPlayerRoute} element={performance} />
          <Route path={coachPlayerPracticeRoute} element={performance} />
          <Route
            path="/coach/rankings"
            element={
              isCoach ? (
                <Suspense
                  fallback={<p role="status">Opening ranking preview…</p>}
                >
                  <CoachRankingPreview
                    uid={member.uid}
                    identity={repository}
                    events={events}
                    official={official}
                    store={ranking}
                  />
                </Suspense>
              ) : (
                denied()
              )
            }
          />
          <Route
            path="/coach/events/*"
            element={
              isCoach ? (
                <Suspense fallback={<p role="status">Opening events…</p>}>
                  <CoachEvents
                    uid={member.uid}
                    identity={repository}
                    courses={courses}
                    events={events}
                    official={official}
                  />
                </Suspense>
              ) : (
                denied()
              )
            }
          />
          <Route
            path="/coach/practice/assignments/*"
            element={
              isCoach ? (
                <Suspense fallback={<p role="status">Opening assignments…</p>}>
                  <CoachAssignments
                    uid={member.uid}
                    repository={assignments}
                    identity={repository}
                    library={drills}
                    results={drillResults}
                  />
                </Suspense>
              ) : (
                denied()
              )
            }
          />
          <Route
            path="/coach/practice/tour"
            element={
              isCoach ? (
                <Suspense fallback={<p role="status">Opening Tour stats…</p>}>
                  <TourGuide practicePath="/coach/practice" coach />
                </Suspense>
              ) : (
                denied()
              )
            }
          />
          <Route
            path="/coach/practice"
            element={
              isCoach ? (
                <Suspense
                  fallback={<p role="status">Opening drill library…</p>}
                >
                  <CoachDrillLibrary uid={member.uid} library={drills} />
                </Suspense>
              ) : (
                denied()
              )
            }
          />
          <Route
            path="/coach/courses"
            element={
              isCoach ? (
                <CourseWorkspace uid={member.uid} library={courses} />
              ) : (
                denied()
              )
            }
          />
          <Route
            path="/coach/*"
            element={
              isCoach ? (
                <CoachMembers uid={member.uid} repository={repository} />
              ) : (
                denied()
              )
            }
          />
          <Route path="*" element={<Navigate to={known ?? home} replace />} />
        </Routes>
      </main>
    </QueryClientProvider>
  );
}
