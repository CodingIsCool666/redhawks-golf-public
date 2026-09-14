import type { PlayerRanking } from "../../application/golf/playerRanking";
import {
  rankingAudienceEntrySchema,
  rankingSharingSchema,
} from "../../domain/golf/rankingPublication";
import { RankingSnapshot, TeamSeason } from "../rankings/PlayerSeasonRanking";
import { PageHeading } from "./PageHeading";
import { featuredRound, samplePlayers, sampleSeason } from "./sampleData";

function standing(
  playerId: string,
  rank: number | null,
  roundsUsed: number,
  metricTenths: number | null,
) {
  return rankingAudienceEntrySchema.parse({
    playerId,
    displayName: samplePlayers.find((player) => player.id === playerId)?.name,
    rank,
    provisional: rank === null,
    eligibleRounds: roundsUsed,
    roundsUsed,
    metricTenths,
    group: null,
  });
}

// A fictional publication, independent of the sample player's practice rounds.
const publication: PlayerRanking = {
  status: "shared",
  sharing: rankingSharingSchema.parse({
    visibility: "team",
    computedAt: Date.parse("2026-11-25T18:00:00Z"),
    policy: {
      eligibleKinds: ["tournament", "qualifier"],
      metric: "grossMean",
      windowSize: 10,
      minimumRounds: 5,
    },
  }),
  publishedAt: Date.parse("2026-11-25T18:05:00Z"),
  entries: [
    standing("cameron", 1, 5, 778),
    standing("avery", 2, 6, 795),
    standing("jordan", 3, 6, 837),
    standing("morgan", null, 3, null),
  ],
};

export default function SampleTeam() {
  return (
    <>
      <PageHeading title="Team" context="Season standings" />
      <div className="player-team-overview">
        <TeamSeason
          teamName="Redhawks Golf"
          season={{
            name: sampleSeason,
            startsOn: "2026-08-01",
            endsOn: "2026-12-31",
          }}
        />
        <section
          className="player-ranking team-ranking"
          aria-labelledby="season-ranking-title"
        >
          <h2 id="season-ranking-title">Season ranking</h2>
          <p className="entry-hint">
            This example uses fictional tournament and qualifier results.
            Practice rounds don’t count.
          </p>
          <RankingSnapshot
            ranking={publication}
            uid={featuredRound.playerId}
            timeZone="America/Chicago"
            showStandings
          />
        </section>
      </div>
    </>
  );
}
