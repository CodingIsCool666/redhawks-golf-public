import { versionRankingPolicy } from "../../domain/golf/ranking";
import type { RankingPolicy } from "../../domain/golf/ranking";
import type { rankingPublicationSchema } from "../../domain/golf/rankingPublication";
import type { Season, Team } from "../../domain/identity/schemas";
import type { z } from "zod";
import type { PlayerRankingReader } from "./playerRanking";
import { previewReadiness } from "./rankingPreview";
import type { RankingPreview, RankingVisibility } from "./rankingPreview";

export type PublishedRanking = z.infer<typeof rankingPublicationSchema>;
export type RankingSettingsChange =
  | { kind: "visibility"; visibility: RankingVisibility }
  | { kind: "withdraw" }
  | { kind: "season"; seasonId: string };

export type RankingRelease = {
  id: string;
  preview: RankingPreview;
  policy: RankingPolicy;
  previousPolicyId: string | null;
  acknowledgedIncomplete: boolean;
};

export interface RankingPublicationStore extends PlayerRankingReader {
  loadPolicy(id: string): Promise<RankingPolicy | null>;
  latestReceipt(seasonId: string): Promise<PublishedRanking | null>;
  activeReceipt(
    seasonId: string,
    publicationId: string,
  ): Promise<PublishedRanking | null>;
  prepare(release: RankingRelease): Promise<void>;
  activate(release: RankingRelease): Promise<PublishedRanking>;
  nextSeason(
    currentEndsOn: string | null,
  ): Promise<{ id: string; season: Season } | null>;
  changeSettings(change: RankingSettingsChange, expected: Team): Promise<void>;
}

export class RankingPublicationError extends Error {
  constructor(
    readonly code: "stale" | "visibility" | "conflict" | "incomplete",
    message: string,
  ) {
    super(message);
    this.name = "RankingPublicationError";
  }
}

export function rankingVisibilityAllowed(
  visibility: RankingVisibility,
  current: RankingVisibility,
) {
  return visibility === "coachOnly" || visibility === current;
}

export async function publishRanking({
  uid,
  publicationId,
  preview,
  acknowledged,
  store,
  loadPreview,
}: {
  uid: string;
  publicationId: string;
  preview: RankingPreview;
  acknowledged: boolean;
  store: RankingPublicationStore;
  loadPreview: () => Promise<RankingPreview>;
}) {
  if (previewReadiness(preview, false, acknowledged) !== "ready")
    throw new RankingPublicationError(
      "incomplete",
      "Complete the preview review before publishing.",
    );
  const receipt = await store.activeReceipt(
    preview.policy.seasonId,
    publicationId,
  );
  if (receipt) {
    if (
      receipt.sourceFingerprint !== preview.sourceFingerprint ||
      receipt.visibility !== preview.visibility ||
      receipt.publishedBy !== uid
    )
      throw new RankingPublicationError(
        "conflict",
        "This publication already has a different snapshot.",
      );
    return receipt;
  }
  const current = await loadPreview();
  if (!rankingVisibilityAllowed(preview.visibility, current.currentVisibility))
    throw new RankingPublicationError(
      "visibility",
      "The proposed audience needs the matching team visibility setting.",
    );
  if (
    current.sourceFingerprint !== preview.sourceFingerprint ||
    current.activePolicyId !== preview.activePolicyId ||
    current.teamUpdatedAt !== preview.teamUpdatedAt ||
    previewReadiness(current, false, acknowledged) !== "ready"
  )
    throw new RankingPublicationError(
      "stale",
      "The ranking source changed. Recalculate the preview.",
    );
  const previous = current.activePolicyId
    ? await store.loadPolicy(current.activePolicyId)
    : null;
  if (!previous && current.activePolicyId)
    throw new RankingPublicationError(
      "conflict",
      "The active policy couldn’t be verified. Recalculate the preview.",
    );
  const policy = versionRankingPolicy(
    preview.policy,
    { createdBy: uid, createdAt: preview.ranking.asOf },
    previous?.seasonId === preview.policy.seasonId ? previous : null,
  );
  const release = {
    id: publicationId,
    preview,
    policy,
    previousPolicyId: current.activePolicyId,
    acknowledgedIncomplete: acknowledged,
  };
  await store.prepare(release);
  const checked = await loadPreview();
  if (
    checked.sourceFingerprint !== preview.sourceFingerprint ||
    checked.activePolicyId !== current.activePolicyId ||
    checked.teamUpdatedAt !== current.teamUpdatedAt ||
    previewReadiness(checked, false, acknowledged) !== "ready"
  )
    throw new RankingPublicationError(
      "stale",
      "The ranking source changed. Recalculate the preview.",
    );
  return store.activate(release);
}
