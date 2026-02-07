import type { z } from "zod";
import type {
  RankingAudienceEntry,
  rankingSharingSchema,
} from "../../domain/golf/rankingPublication";

export type PlayerRanking =
  | { status: "unpublished" | "coachOnly" | "legacy" }
  | {
      status: "shared";
      sharing: z.infer<typeof rankingSharingSchema>;
      publishedAt: number;
      entries: RankingAudienceEntry[];
    };

export interface PlayerRankingReader {
  loadPlayerRanking(seasonId: string, uid: string): Promise<PlayerRanking>;
}
