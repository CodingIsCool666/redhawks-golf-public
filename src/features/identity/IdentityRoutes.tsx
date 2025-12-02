import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import type { CourseLibrary } from "../../application/golf/repositories";
import { demoTeamId } from "../../application/identity/repository";
import type { IdentityRepository } from "../../application/identity/repository";
import type { Member } from "../../domain/identity/schemas";
import { CourseWorkspace } from "../courses/CourseWorkspace";
import type {
  AuthService,
  AuthSession,
} from "../../infrastructure/firebase/authService";
import { ApplicantAccess } from "./ApplicantAccess";
import { AccountForm, SignOutButton, VerifyEmail } from "./AuthScreens";
import { CoachMembers } from "./CoachMembers";
import { IdentityFrame } from "./IdentityFrame";
import { useIdentityRecord } from "./useIdentityRecord";

type SessionState =
  | { status: "loading" | "unavailable" }
  | { status: "ready"; session: AuthSession | null };
const memberPaths = new Set([
  "/player/home",
  "/coach/overview",
  "/coach/members",
  "/coach/courses",
]);

export function IdentityRoutes({
  auth,
  repository,
  courses,
}: {
  auth: AuthService;
  repository: IdentityRepository;
  courses: CourseLibrary;
}) {
  const [state, setState] = useState<SessionState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const location = useLocation();
  const previous: unknown = location.state;
  const remembered =
    previous && typeof previous === "object" && "returnTo" in previous
      ? previous.returnTo
      : undefined;
  const returnTo = memberPaths.has(location.pathname)
    ? location.pathname
    : typeof remembered === "string" && memberPaths.has(remembered)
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
        <Link className="text-link" to="/preview/player/home">
          View sample app
        </Link>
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
    <VerifiedAccess
      key={state.session.uid}
      uid={state.session.uid}
      returnTo={returnTo}
      repository={repository}
      auth={auth}
      courses={courses}
    />
  );
}

function VerifiedAccess({
  uid,
  returnTo,
  repository,
  auth,
  courses,
}: {
  uid: string;
  returnTo: string | undefined;
  repository: IdentityRepository;
  auth: AuthService;
  courses: CourseLibrary;
}) {
  const { state, retry } = useIdentityRecord(uid, repository.watchMember);
  const [error, setError] = useState("");
  if (state.status === "loading")
    return (
      <IdentityFrame title="Checking team access">
        <p role="status">Loading…</p>
      </IdentityFrame>
    );
  if (state.status === "unavailable") {
    return (
      <IdentityFrame title="Team access unavailable">
        <p className="identity-copy">
          Connect to the emulator to check your membership.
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
  if (state.value?.status === "active") {
    return (
      <AuthorizedWorkspace
        key={state.value.role}
        member={state.value}
        returnTo={returnTo}
        repository={repository}
        auth={auth}
        courses={courses}
      />
    );
  }
  return (
    <ApplicantAccess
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
}: {
  member: Member;
  returnTo: string | undefined;
  repository: IdentityRepository;
  auth: AuthService;
  courses: CourseLibrary;
}) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: 15_000 } },
      }),
  );
  const [error, setError] = useState("");
  const isCoach = member.role === "coach";
  const home = isCoach ? "/coach/members" : "/player/home";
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
          <div className="header-actions">
            <SignOutButton
              auth={auth}
              onError={() => setError("Sign-out failed. Try again.")}
            />
          </div>
        </div>
        {isCoach && (
          <nav className="workspace-subnav" aria-label="Coach workspace">
            <NavLink to="/coach/members" className="nav-link">
              Team access
            </NavLink>
            <NavLink to="/coach/courses" className="nav-link">
              Course library
            </NavLink>
          </nav>
        )}
      </header>
      <main className="workspace-content" id="main-content" tabIndex={-1}>
        {error && (
          <p className="identity-error" role="alert">
            {error}
          </p>
        )}
        <Routes>
          <Route
            path="/player/home"
            element={
              isCoach ? (
                denied()
              ) : (
                <PlayerAccess uid={member.uid} repository={repository} />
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

function PlayerAccess({
  uid,
  repository,
}: {
  uid: string;
  repository: IdentityRepository;
}) {
  const access = useQuery({
    queryKey: ["identity", demoTeamId, uid, "team"],
    queryFn: () => repository.getTeamContext(),
  });
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="page-context">
            {access.data?.season?.name ?? "Player workspace"}
          </p>
          <h1>My team</h1>
        </div>
      </div>
      <section className="panel player-access-panel">
        {access.isPending ? (
          <p role="status">Loading your team…</p>
        ) : access.isError ? (
          <>
            <h2>Team details unavailable</h2>
            <p className="identity-copy">
              Check your connection and try again.
            </p>
            <button
              className="button button-primary"
              onClick={() => void access.refetch()}
            >
              Try again
            </button>
          </>
        ) : (
          <>
            <h2>{access.data.team.name}</h2>
            <p className="identity-copy">
              Your coach approved your team access.
            </p>
          </>
        )}
      </section>
    </>
  );
}
