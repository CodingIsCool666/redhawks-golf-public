import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Plus } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import type {
  CourseLibrary,
  EventRepository,
  OfficialRoundRepository,
  PracticeRepository,
} from "../../application/golf/repositories";
import type { PlayerRankingReader } from "../../application/golf/playerRanking";
import type { DrillAssignments } from "../../application/golf/assignments";
import type { DrillLibrary } from "../../application/golf/drills";
import type { DrillResults } from "../../application/golf/drillResults";
import type { SeasonExportService } from "../../application/golf/seasonExport";
import { demoTeamId } from "../../application/identity/repository";
import type { IdentityRepository } from "../../application/identity/repository";
import { localGolfDate } from "../../domain/golf/values";
import {
  PlayerSeasonRanking,
  TeamSeason,
} from "../rankings/PlayerSeasonRanking";
import { DraftScore } from "./DraftScore";
import { PlayerHomeOverview } from "./PlayerHomeOverview";
import { TournamentSchedule } from "../events/TournamentSchedule";
import { PlayerRoundHistory } from "./PlayerRoundHistory";
import { RoundStats, type ScoringSelection } from "./RoundStats";
import { RoundSetup } from "./RoundSetup";
import { GolfDate } from "./ScorecardSummary";
import { practiceDrafts } from "./practiceDrafts";
import type { PracticeDrafts } from "./practiceDrafts";
import { practiceDraftKey } from "./practiceQueryKeys";
import { useRoundSync } from "./useRoundSync";
import { playerPracticePath } from "../drills/playerDrillPaths";
import { DeviceSettings } from "../identity/DeviceSettings";
import { SeasonExportPanel } from "../identity/SeasonExportPanel";
import "./practice.css";

const PlayerDrills = lazy(async () => ({
  default: (await import("../drills/PlayerDrills")).PlayerDrills,
}));

export function PracticeRoutes({
  uid,
  identity,
  courses,
  drills,
  assignments,
  drillResults,
  practice,
  official,
  events,
  ranking,
  seasonExport,
  localOnly,
}: {
  uid: string;
  identity: IdentityRepository;
  courses: CourseLibrary;
  drills: DrillLibrary;
  assignments: DrillAssignments;
  drillResults: DrillResults;
  practice: PracticeRepository;
  official: OfficialRoundRepository;
  events: EventRepository;
  ranking: PlayerRankingReader;
  seasonExport: SeasonExportService;
  localOnly: boolean;
}) {
  const drafts = useMemo(() => practiceDrafts(uid), [uid]);
  const retry = useRoundSync(uid, drafts, practice, official, !localOnly);
  const access = useQuery({
    queryKey: ["identity", demoTeamId, uid, "team"],
    queryFn: () => identity.getTeamContext(),
    enabled: !localOnly,
  });
  const { pathname, key: routeKey, state } = useLocation();
  const practiceLength = requestedPracticeLength(state);
  // A drill visit can return to this Stats entry. A fresh tab visit starts over.
  const [statsReturn, setStatsReturn] = useState<{
    key: string;
    seasonId: string;
    filters: ScoringSelection;
  } | null>(null);
  const teamView = pathname.startsWith(playerPracticePath + "/")
    ? playerPracticePath
    : pathname;
  const refreshTeam = access.refetch;
  useEffect(() => {
    if (
      !localOnly &&
      (teamView === "/player/home" ||
        teamView === "/player/schedule" ||
        teamView === "/player/rounds" ||
        teamView === "/player/stats" ||
        teamView === "/player/team" ||
        teamView === playerPracticePath)
    )
      void refreshTeam({ cancelRefetch: false });
  }, [teamView, localOnly, refreshTeam]);
  const confirmedSeason =
    access.data?.team.activeSeasonId && access.data.season
      ? {
          ...access.data,
          season: access.data.season,
          seasonId: access.data.team.activeSeasonId,
        }
      : null;
  const active = localOnly ? null : confirmedSeason;
  const returning =
    statsReturn?.key === routeKey && statsReturn.seasonId === active?.seasonId
      ? statsReturn.filters
      : null;
  return (
    <>
      {localOnly && (
        <p className="local-only-banner" role="status">
          Team connection unavailable. Drafts are available on this device.
        </p>
      )}
      <Routes>
        <Route
          path="settings"
          element={
            <DeviceSettings
              role="player"
              dataExport={
                <SeasonExportPanel
                  uid={uid}
                  role="player"
                  connected={!localOnly}
                  service={seasonExport}
                />
              }
            />
          }
        />
        <Route
          path="practice/*"
          element={
            active && !access.isError ? (
              <Suspense fallback={<p role="status">Opening practice…</p>}>
                <PlayerDrills
                  key={active.seasonId}
                  uid={uid}
                  seasonId={active.seasonId}
                  season={active.season}
                  timeZone={active.team.timezone}
                  library={drills}
                  assignments={assignments}
                  results={drillResults}
                />
              </Suspense>
            ) : (
              <section className="standalone-status">
                <h1>Practice</h1>
                <p role="status">
                  {localOnly
                    ? "Reconnect to open drills and log practice."
                    : access.isPending
                      ? "Checking the active season…"
                      : access.isError
                        ? "Your active season couldn’t be checked."
                        : "Practice opens when a season starts."}
                </p>
                {!localOnly && access.isError && (
                  <button
                    className="button button-secondary"
                    onClick={() => void refreshTeam()}
                  >
                    Try again
                  </button>
                )}
              </section>
            )
          }
        />
        <Route
          path="home"
          element={
            <>
              <h1
                className={
                  active && !access.isError ? "sr-only" : "practice-heading"
                }
              >
                My team
              </h1>
              {!localOnly && access.isPending && (
                <p role="status">Loading your team…</p>
              )}
              {!localOnly && access.isError && (
                <p role="alert">
                  Team details couldn’t be loaded.{" "}
                  <button
                    className="text-link"
                    onClick={() => void access.refetch()}
                  >
                    Try again
                  </button>
                </p>
              )}
              {!localOnly && access.data && !active && (
                <section
                  className="practice-intro"
                  aria-labelledby="player-team-name"
                >
                  <div>
                    <h2 id="player-team-name">{access.data.team.name}</h2>
                    <p>Round logging opens when your coach starts a season.</p>
                  </div>
                </section>
              )}
              <DraftList uid={uid} drafts={drafts} />
              {active && !access.isError && (
                <PlayerHomeOverview
                  season={active.season}
                  results={drillResults}
                  uid={uid}
                  seasonId={active.seasonId}
                  timeZone={active.team.timezone}
                  assignments={assignments}
                  events={events}
                  official={official}
                  practice={practice}
                  ranking={ranking}
                  routeKey={routeKey}
                />
              )}
            </>
          }
        />
        <Route
          path="rounds"
          element={
            <>
              <header className="practice-heading rounds-heading">
                <h1>Rounds</h1>
                {active && <LogRoundLink />}
              </header>
              <DraftList uid={uid} drafts={drafts} />
              {!localOnly && access.isPending && (
                <p role="status">Checking the active season…</p>
              )}
              {!localOnly && access.isError && (
                <p role="alert">
                  The active season couldn’t be checked.{" "}
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => void refreshTeam()}
                  >
                    Try again
                  </button>
                </p>
              )}
              {!localOnly && access.isSuccess && !active && (
                <p className="practice-empty">
                  Rounds appear when your coach starts a season.
                </p>
              )}
              {active && !access.isError && (
                <PlayerRoundHistory
                  uid={uid}
                  active={{ id: active.seasonId, season: active.season }}
                  identity={identity}
                  official={official}
                  practice={practice}
                />
              )}
            </>
          }
        />
        <Route
          path="stats"
          element={
            <>
              <header className="practice-heading player-stats-heading">
                <div>
                  {active && (
                    <p className="practice-overline">{active.season.name}</p>
                  )}
                  <h1>My stats</h1>
                </div>
                {active && <LogRoundLink secondary />}
              </header>
              {active && (
                <RoundStats
                  key={routeKey}
                  initialKind={
                    returning?.kind ??
                    (practiceLength ? "practice" : "tournament")
                  }
                  initialLength={returning?.length ?? practiceLength ?? 18}
                  initialPeriod={returning?.period}
                  onBrowseDrills={(filters) =>
                    setStatsReturn({
                      key: routeKey,
                      seasonId: active.seasonId,
                      filters,
                    })
                  }
                  uid={uid}
                  seasonId={active.seasonId}
                  timeZone={active.team.timezone}
                  rounds={practice}
                  official={official}
                  events={events}
                />
              )}
              {!localOnly && access.isPending && (
                <p role="status">Loading the active season…</p>
              )}
              {!localOnly && access.isError && (
                <p role="alert">
                  The active season couldn’t be loaded.{" "}
                  <button
                    className="text-link"
                    onClick={() => void access.refetch()}
                  >
                    Try again
                  </button>
                </p>
              )}
              {!localOnly && access.isSuccess && !active && (
                <p className="practice-empty">
                  Stats appear when your coach starts a season.
                </p>
              )}
            </>
          }
        />
        <Route
          path="schedule"
          element={
            active && !access.isError ? (
              <TournamentSchedule
                uid={uid}
                events={events}
                official={official}
                seasonId={active.seasonId}
                timeZone={active.team.timezone}
                seasonName={active.season.name}
              />
            ) : (
              <section className="standalone-status">
                <h1>Tournament schedule</h1>
                <p role="status">
                  {localOnly
                    ? "Reconnect to check your schedule."
                    : access.isPending
                      ? "Checking the season…"
                      : access.isError
                        ? "Couldn’t load the season."
                        : "Your coach hasn’t started a season yet."}
                </p>
                {access.isError && !localOnly && (
                  <button
                    className="text-link"
                    onClick={() => void access.refetch()}
                  >
                    Try again
                  </button>
                )}
                <Link className="text-link" to="/player/home">
                  Back home
                </Link>
              </section>
            )
          }
        />
        <Route
          path="team"
          element={
            <>
              <header className="practice-heading player-team-heading">
                <h1>Team</h1>
                <Link className="button button-secondary" to="/player/schedule">
                  Schedule <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </header>
              {active && !access.isError && (
                <div className="player-team-overview">
                  <TeamSeason
                    teamName={active.team.name}
                    season={active.season}
                  />
                  <PlayerSeasonRanking
                    key={routeKey}
                    uid={uid}
                    seasonId={active.seasonId}
                    timeZone={active.team.timezone}
                    reader={ranking}
                    showStandings
                  />
                </div>
              )}
              {!localOnly && access.isPending && (
                <p role="status">Loading your team…</p>
              )}
              {!localOnly && access.isError && (
                <p role="alert">
                  Team details couldn’t be loaded.{" "}
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => void refreshTeam()}
                  >
                    Try again
                  </button>
                </p>
              )}
              {!localOnly && access.isSuccess && !active && (
                <p className="practice-empty">
                  Standings appear when your coach starts a season and publishes
                  rankings.
                </p>
              )}
            </>
          }
        />
        <Route
          path="rounds/new"
          element={
            confirmedSeason ? (
              <RoundSetup
                key={confirmedSeason.seasonId}
                uid={uid}
                seasonId={confirmedSeason.seasonId}
                team={confirmedSeason.team}
                season={confirmedSeason.season}
                courses={courses}
                drafts={drafts}
                localOnly={localOnly}
              />
            ) : (
              <section className="entry-shell">
                <h1>Log a round</h1>
                <p role="status">
                  {access.isPending
                    ? "Checking the active season…"
                    : "A connection and an active season are needed to start a round."}
                </p>
                {access.isError && (
                  <button
                    className="button button-secondary"
                    onClick={() => void access.refetch()}
                  >
                    Try again
                  </button>
                )}
                <Link className="text-link" to="/player/rounds">
                  Back to rounds
                </Link>
              </section>
            )
          }
        />
        <Route
          path="rounds/:roundId"
          element={
            <DraftScore
              uid={uid}
              drafts={drafts}
              rounds={practice}
              official={official}
              activeSeasonId={active?.seasonId ?? null}
              today={
                active ? localGolfDate(new Date(), active.team.timezone) : null
              }
              localOnly={localOnly}
              retry={retry}
            />
          }
        />
        <Route path="*" element={<Navigate to="/player/home" replace />} />
      </Routes>
    </>
  );
}

function requestedPracticeLength(state: unknown) {
  if (!state || typeof state !== "object" || !("practiceLength" in state))
    return null;
  const length = state.practiceLength;
  return length === 9 || length === 18 ? length : null;
}

function LogRoundLink({ secondary = false }: { secondary?: boolean }) {
  // Keep white text off the light button while switching between tabs.
  const variant = secondary ? "button-secondary" : "button-primary";
  return (
    <Link key={variant} className={`button ${variant}`} to="/player/rounds/new">
      <Plus size={17} aria-hidden="true" />
      Log a round
    </Link>
  );
}

function DraftList({ uid, drafts }: { uid: string; drafts: PracticeDrafts }) {
  const list = useQuery({
    queryKey: practiceDraftKey(uid),
    queryFn: drafts.list,
    networkMode: "always",
  });
  if (list.isPending)
    return <p role="status">Checking this device for drafts…</p>;
  if (list.isError)
    return (
      <p role="alert">
        Drafts couldn’t be opened on this device.{" "}
        <button className="text-link" onClick={() => void list.refetch()}>
          Try again
        </button>
      </p>
    );
  if (list.data.length === 0) return null;
  return (
    <section className="practice-drafts" aria-labelledby="draft-list-title">
      <h2 id="draft-list-title">In progress</h2>
      <ul className="practice-list">
        {list.data.map((draft) => (
          <li key={draft.roundId}>
            <Link className="draft-row" to={"/player/rounds/" + draft.roundId}>
              <div>
                <strong>{draft.courseSnapshot.courseName}</strong>
                <span>
                  {draft.kind !== "practice" &&
                    (draft.kind === "qualifier"
                      ? "Qualifier · "
                      : "Tournament · ")}
                  {draft.courseSnapshot.length} holes ·{" "}
                  <GolfDate value={draft.playedOn} />
                </span>
              </div>
              <span className="draft-row-action">
                {draft.syncState === "editing" ? "Resume" : "View"}{" "}
                <ArrowRight size={17} aria-hidden="true" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
