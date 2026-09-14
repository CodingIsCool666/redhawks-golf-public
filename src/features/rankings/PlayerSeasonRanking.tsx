import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useId } from "react";
import type {
  PlayerRanking,
  PlayerRankingReader,
} from "../../application/golf/playerRanking";
import { demoTeamId } from "../../application/identity/repository";
import type { RankingAudienceEntry } from "../../domain/golf/rankingPublication";
import { GolfDate } from "../practice/ScorecardSummary";
import "./player-ranking.css";

const rankingMessage = {
  unpublished: "Season standings appear here after your coach publishes them.",
  coachOnly: "Season standings are visible to coaches.",
  legacy: "Ask your coach to update this season’s publication.",
};

export function TeamSeason({
  teamName,
  season,
}: {
  teamName: string;
  season: { name: string; startsOn: string; endsOn: string };
}) {
  return (
    <section
      className="player-team-season"
      aria-labelledby="player-team-season-title"
    >
      <img src="/icons/icon-192.png" width="64" height="64" alt="" />
      <div>
        <p>{teamName}</p>
        <h2 id="player-team-season-title">{season.name}</h2>
        <p className="player-team-season-dates">
          <GolfDate value={season.startsOn} /> to{" "}
          <GolfDate value={season.endsOn} />
        </p>
      </div>
    </section>
  );
}

export function PlayerSeasonRanking({
  uid,
  seasonId,
  timeZone,
  reader,
  showStandings = false,
}: {
  uid: string;
  seasonId: string;
  timeZone: string;
  reader: PlayerRankingReader;
  showStandings?: boolean;
}) {
  const viewId = useId();
  const ranking = useQuery({
    queryKey: ["rankings", demoTeamId, uid, seasonId, "player", viewId],
    queryFn: () => reader.loadPlayerRanking(seasonId, uid),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
  return (
    <section
      className={
        showStandings ? "player-ranking team-ranking" : "player-ranking"
      }
      aria-labelledby="season-ranking-title"
    >
      <h2 id="season-ranking-title">Season ranking</h2>
      {ranking.isPending || ranking.fetchStatus !== "idle" ? (
        <p className="entry-hint" role="status">
          {ranking.isPaused
            ? "Reconnect to check standings."
            : "Checking standings…"}
        </p>
      ) : ranking.isError ? (
        <p className="entry-hint" role="alert">
          Season standings couldn’t be loaded.{" "}
          <button
            type="button"
            className="text-link"
            onClick={() => void ranking.refetch()}
          >
            Try again
          </button>
        </p>
      ) : (
        <RankingSnapshot
          ranking={ranking.data}
          uid={uid}
          timeZone={timeZone}
          showStandings={showStandings}
        />
      )}
    </section>
  );
}

export function RankingSnapshot({
  ranking,
  uid,
  timeZone,
  showStandings,
}: {
  ranking: PlayerRanking;
  uid: string;
  timeZone: string;
  showStandings: boolean;
}) {
  if (ranking.status !== "shared")
    return <p className="entry-hint">{rankingMessage[ranking.status]}</p>;
  const { sharing, entries, publishedAt } = ranking;
  const { policy } = sharing;
  const mine = entries.find((entry) => entry.playerId === uid);
  const rank = mine?.rank ?? null;
  const tied =
    sharing.visibility === "team" &&
    rank !== null &&
    entries.some((entry) => entry.playerId !== uid && entry.rank === rank);
  const meanLabel =
    policy.metric === "grossMean" ? "Gross mean" : "Normalized mean";
  const formatTime = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  });
  const computed = new Date(sharing.computedAt);
  const published = new Date(publishedAt);
  return (
    <>
      {mine ? (
        <div className="player-ranking-score">
          <div>
            <p className="player-ranking-label">
              {tied ? "Your rank (tied)" : "Your rank"}
            </p>
            <p
              className={
                mine.provisional
                  ? "player-ranking-provisional"
                  : "player-ranking-number"
              }
            >
              {mine.provisional ? "Provisional" : rank}
            </p>
          </div>
          <div>
            {mine.provisional ? (
              <>
                <p className="player-ranking-metric">
                  {policy.minimumRounds - mine.roundsUsed} more to rank
                </p>
                <p className="entry-hint">
                  {mine.roundsUsed} of {policy.minimumRounds} qualifying rounds
                </p>
              </>
            ) : (
              <>
                <p className="player-ranking-label">{meanLabel}</p>
                <p className="player-ranking-metric">{displayMean(mine)}</p>
                <p className="entry-hint">
                  {mine.roundsUsed} of {mine.eligibleRounds} eligible rounds
                  used
                </p>
              </>
            )}
          </div>
        </div>
      ) : (
        <p className="entry-hint">
          Your entry can appear when the coach publishes updated standings.
        </p>
      )}
      <div className="player-ranking-context entry-hint">
        <div className="player-ranking-timestamps">
          <p>
            As of{" "}
            <time dateTime={computed.toISOString()}>
              {formatTime.format(computed)}
            </time>
          </p>
          {showStandings && (
            <p>
              Published{" "}
              <time dateTime={published.toISOString()}>
                {formatTime.format(published)}
              </time>
            </p>
          )}
        </div>
        {showStandings && sharing.visibility === "ownOnly" && (
          <p>Your ranking is visible to you and your coaches.</p>
        )}
      </div>
      {showStandings && sharing.visibility === "team" && (
        <section
          className="player-ranking-standings"
          aria-labelledby="team-standings-title"
        >
          <h3 id="team-standings-title">Team standings</h3>
          {entries.length === 0 ? (
            <p className="entry-hint">
              No players are included in this publication.
            </p>
          ) : (
            <table>
              <caption className="sr-only">
                Current published team standings
              </caption>
              <colgroup>
                <col className="player-rank-column" />
                <col />
                <col className="player-mean-column" />
                <col className="player-rounds-column" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Rank</th>
                  <th scope="col">Player</th>
                  <th scope="col">Mean</th>
                  <th scope="col">Rounds used</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr
                    key={entry.playerId}
                    data-current={entry.playerId === uid || undefined}
                  >
                    <td>
                      <span aria-hidden="true">Rank</span>
                      {entry.rank ?? "—"}
                    </td>
                    <th scope="row">
                      {entry.displayName}{" "}
                      {entry.playerId === uid && (
                        <span className="entry-hint">You</span>
                      )}
                      {entry.provisional && (
                        <span className="entry-hint">Provisional</span>
                      )}
                    </th>
                    <td>
                      <span aria-hidden="true">Mean</span>
                      {displayMean(entry)}
                    </td>
                    <td>
                      <span aria-hidden="true">Rounds used</span>
                      {entry.roundsUsed}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
      {showStandings && (
        <details className="player-ranking-policy">
          <summary>
            Ranking rules <ChevronDown size={17} aria-hidden="true" />
          </summary>
          <div className="entry-hint">
            <p>
              18-hole {policy.eligibleKinds.join(" and ")} results · Latest{" "}
              {policy.windowSize} · {policy.minimumRounds} to rank
            </p>
            <p>
              {policy.metric === "normalizedMean"
                ? "Normalized mean uses the played tee’s rating and slope."
                : "Gross mean averages strokes on the course and tees played."}
            </p>
          </div>
        </details>
      )}
    </>
  );
}

function displayMean(entry: RankingAudienceEntry) {
  return entry.metricTenths === null
    ? "—"
    : (entry.metricTenths / 10).toFixed(1);
}
