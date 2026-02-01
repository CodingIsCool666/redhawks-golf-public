import type { z } from "zod";
import type {
  RankingAudienceEntry,
  rankingSharingSchema,
} from "../../domain/golf/rankingPublication";
import type { Team } from "../../domain/identity/schemas";

export type PlayerRanking =
  | { status: "unpublished" | "coachOnly" | "legacy" }
  | {
      status: "shared";
      sharing: z.infer<typeof rankingSharingSchema>;
      publishedAt: number;
      entries: RankingAudienceEntry[];
    };

export interface PlayerRankingReader {
  loadPlayerRanking(
    seasonId: string,
    uid: string,
    visibility: Team["rankingVisibility"],
  ): Promise<PlayerRanking>;
}
