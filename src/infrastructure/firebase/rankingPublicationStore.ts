import {
  Timestamp,
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import type { DocumentReference, Firestore } from "firebase/firestore";
import { FirebaseError } from "firebase/app";
import type { PlayerRanking } from "../../application/golf/playerRanking";
import {
  RankingPublicationError,
  rankingVisibilityAllowed,
} from "../../application/golf/rankingPublisher";
import type {
  RankingPublicationStore,
  RankingRelease,
} from "../../application/golf/rankingPublisher";
import { rankingPolicySchema } from "../../domain/golf/ranking";
import {
  audienceEntry,
  rankingAudienceSchema,
  rankingBuildSchema,
  rankingChunkId,
  rankingChunkCount,
  rankingChunkSchema,
  rankingChunkSize,
  rankingChunksPerPart,
  rankingPartCount,
  rankingPartSchema,
  rankingPublicationSchema,
  rankingStateSchema,
  unpublishedRankingState,
} from "../../domain/golf/rankingPublication";
import { documentIdSchema, sameGolfPayload } from "../../domain/golf/values";
import { seasonSchema, teamSchema } from "../../domain/identity/schemas";
import { timestampFields } from "./timestamps";

function changedPublication() {
  return new RankingPublicationError(
    "conflict",
    "The active ranking changed. Recalculate the preview.",
  );
}

async function getConfirmed(ref: DocumentReference) {
  const snapshot = await getDocFromServer(ref);
  if (snapshot.metadata.hasPendingWrites) throw changedPublication();
  return snapshot;
}

export function createRankingPublicationStore(
  db: Firestore,
  teamId: string,
): RankingPublicationStore {
  const team = doc(db, "teams", documentIdSchema.parse(teamId));
  const policyRef = (id: string) =>
    doc(team, "rankingPolicies", documentIdSchema.parse(id));
  const publicationRef = (id: string) =>
    doc(team, "rankingPublications", documentIdSchema.parse(id));
  const stateRef = (seasonId: string) =>
    doc(team, "rankingState", documentIdSchema.parse(seasonId));
  const seasonRef = (seasonId: string) =>
    doc(team, "seasons", documentIdSchema.parse(seasonId));

  async function loadPointer(seasonId: string, read = getConfirmed) {
    const state = await read(stateRef(seasonId));
    if (!state.exists()) return null;
    const data = timestampFields(state.data(), ["publishedAt"]);
    if (data?.sharing)
      data.sharing =
        timestampFields(data.sharing, ["computedAt"]) ?? data.sharing;
    return rankingStateSchema.parse(data);
  }

  async function loadReceipt(id: string, read = getConfirmed) {
    const snapshot = await read(publicationRef(id));
    return snapshot.exists()
      ? rankingPublicationSchema.parse(
          timestampFields(snapshot.data(), ["computedAt", "publishedAt"]),
        )
      : null;
  }

  async function activeReceipt(seasonId: string, id: string) {
    const value = await loadReceipt(id);
    if (!value) return null;
    const pointer = await loadPointer(seasonId);
    if (
      value.seasonId !== seasonId ||
      pointer?.activePublicationId !== id ||
      pointer.policyId !== value.policyId ||
      pointer.publishedAt !== value.publishedAt ||
      (pointer.schemaVersion === 2 &&
        (pointer.sharing?.visibility ?? "coachOnly") !== value.visibility)
    )
      throw changedPublication();
    return value;
  }

  return {
    activeReceipt,
    async nextSeason(currentEndsOn) {
      const range = currentEndsOn
        ? [where("startsOn", ">", currentEndsOn)]
        : [];
      const results = await getDocsFromServer(
        query(
          collection(team, "seasons"),
          where("status", "==", "active"),
          ...range,
          orderBy("startsOn"),
          limit(1),
        ),
      );
      const next = results.docs[0];
      return next
        ? {
            id: documentIdSchema.parse(next.id),
            season: seasonSchema.parse(
              timestampFields(next.data(), ["createdAt", "updatedAt"]),
            ),
          }
        : null;
    },
    async changeSettings(change, expected) {
      await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(team);
        const current = teamSchema.parse(
          timestampFields(snapshot.data(), ["createdAt", "updatedAt"]),
        );
        if (
          current.updatedAt !== expected.updatedAt ||
          current.activeSeasonId !== expected.activeSeasonId ||
          current.rankingVisibility !== expected.rankingVisibility ||
          current.activePolicyId !== expected.activePolicyId
        )
          throw changedPublication();
        let seasonId = current.activeSeasonId;
        if (change.kind === "season") {
          const next = await transaction.get(seasonRef(change.seasonId));
          const season = seasonSchema.parse(
            timestampFields(next.data(), ["createdAt", "updatedAt"]),
          );
          if (season.status !== "active") throw changedPublication();
          if (seasonId) {
            const old = await transaction.get(seasonRef(seasonId));
            const previous = seasonSchema.parse(
              timestampFields(old.data(), ["createdAt", "updatedAt"]),
            );
            if (
              previous.status !== "active" ||
              season.startsOn <= previous.endsOn
            )
              throw changedPublication();
            transaction.update(old.ref, {
              status: "archived",
              updatedAt: serverTimestamp(),
            });
          }
          seasonId = change.seasonId;
        }
        transaction.update(team, {
          activeSeasonId: seasonId,
          rankingVisibility:
            change.kind === "visibility"
              ? change.visibility
              : current.rankingVisibility,
          updatedAt: serverTimestamp(),
        });
        for (const id of new Set([current.activeSeasonId, seasonId])) {
          if (id) transaction.set(stateRef(id), unpublishedRankingState);
        }
      });
    },
    async loadPlayerRanking(seasonId, uid) {
      type Pointer = Awaited<ReturnType<typeof loadPointer>>;
      const playerId = documentIdSchema.parse(uid);
      async function loadAudience(
        state: Pointer,
        read: typeof getConfirmed,
      ): Promise<PlayerRanking> {
        if (!state?.activePublicationId || state.publishedAt === null)
          return { status: "unpublished" };
        if (state.schemaVersion === 1) return { status: "legacy" };
        const { sharing, publishedAt } = state;
        if (!sharing) return { status: "coachOnly" };

        const { visibility } = sharing;
        const audienceId = visibility === "team" ? "team" : "p_" + playerId;
        const ref = doc(
          publicationRef(state.activePublicationId),
          "audiences",
          audienceId,
        );
        const snapshot = await read(ref);
        if (!snapshot.exists() && visibility === "ownOnly")
          return { status: "shared", sharing, publishedAt, entries: [] };
        const audience = rankingAudienceSchema.parse(
          timestampFields(snapshot.data(), ["computedAt"]),
        );
        if (
          audience.seasonId !== seasonId ||
          audience.policyId !== state.policyId ||
          audience.computedAt !== sharing.computedAt ||
          audience.entries.some(
            (entry) =>
              entry.roundsUsed > sharing.policy.windowSize ||
              entry.provisional !==
                entry.roundsUsed < sharing.policy.minimumRounds,
          ) ||
          (visibility === "team"
            ? audience.audienceType !== "team"
            : audience.audienceType !== "player" ||
              audience.playerId !== playerId)
        )
          throw changedPublication();
        return {
          status: "shared",
          sharing,
          publishedAt,
          entries: audience.entries,
        };
      }

      const loadActiveRanking = () =>
        runTransaction(db, async (transaction) => {
          const read = (ref: DocumentReference) => transaction.get(ref);
          const pointer = await loadPointer(seasonId, read);
          return loadAudience(pointer, read);
        });

      try {
        return await loadActiveRanking();
      } catch (error) {
        if (
          !(error instanceof FirebaseError) ||
          error.code !== "permission-denied"
        )
          throw error;
        return loadActiveRanking();
      }
    },
    latestReceipt(seasonId) {
      return runTransaction(db, async (transaction) => {
        const read = (ref: DocumentReference) => transaction.get(ref);
        const pointer = await loadPointer(seasonId, read);
        if (!pointer?.activePublicationId) return null;
        const value = await loadReceipt(pointer.activePublicationId, read);
        if (
          !value ||
          value.seasonId !== seasonId ||
          value.policyId !== pointer.policyId ||
          value.publishedAt !== pointer.publishedAt ||
          (pointer.schemaVersion === 2 &&
            (pointer.sharing?.visibility ?? "coachOnly") !== value.visibility)
        )
          throw changedPublication();
        return value;
      });
    },
    async loadPolicy(id) {
      const snapshot = await getConfirmed(policyRef(id));
      return snapshot.exists()
        ? rankingPolicySchema.parse(
            timestampFields(snapshot.data(), ["createdAt"]),
          )
        : null;
    },

    async prepare({ id, preview, policy }) {
      const publication = publicationRef(id);
      const build = doc(publication, "build", "manifest");
      const entries = preview.ranking.entries.map(audienceEntry);
      const teamSnapshot = await getConfirmed(team);
      const teamUpdatedAt: unknown = teamSnapshot.get("updatedAt");
      if (
        !(teamUpdatedAt instanceof Timestamp) ||
        teamUpdatedAt.toMillis() !== preview.teamUpdatedAt
      )
        throw changedPublication();
      const fields = {
        schemaVersion: 1,
        seasonId: policy.seasonId,
        policyId: id,
        computedAt: preview.ranking.asOf,
      } as const;
      const manifest = {
        ...fields,
        schemaVersion: 2,
        visibility: preview.visibility,
        sourceFingerprint: preview.sourceFingerprint,
        playerIds: entries.map((entry) => entry.playerId),
        createdBy: policy.createdBy,
        teamUpdatedAt: preview.teamUpdatedAt,
      };
      const existing = await getConfirmed(build);
      let cursor = 0;
      if (existing.exists()) {
        const saved = rankingBuildSchema.parse(
          timestampFields(existing.data(), [
            "computedAt",
            "createdAt",
            "teamUpdatedAt",
          ]),
        );
        cursor = saved.cursor;
        if (
          !sameGolfPayload(saved, {
            ...manifest,
            cursor,
            createdAt: saved.createdAt,
          })
        )
          throw changedPublication();
      } else {
        await setDoc(build, {
          ...manifest,
          computedAt: Timestamp.fromMillis(fields.computedAt),
          teamUpdatedAt,
          cursor,
          createdAt: serverTimestamp(),
        });
      }
      if (preview.visibility === "ownOnly") {
        for (const [index, entry] of entries.slice(cursor).entries()) {
          const value = rankingAudienceSchema.parse({
            ...fields,
            audienceType: "player",
            playerId: entry.playerId,
            entries: [entry],
          });
          const batch = writeBatch(db);
          batch.set(doc(publication, "audiences", "p_" + entry.playerId), {
            ...value,
            computedAt: Timestamp.fromMillis(value.computedAt),
          });
          batch.update(build, { cursor: cursor + index + 1 });
          await batch.commit();
        }
      } else {
        for (let index = 0; index < rankingChunkCount; index += 1) {
          const ref = doc(publication, "teamChunks", rankingChunkId(index));
          const existingChunk = await getConfirmed(ref);
          const value = rankingChunkSchema.parse({
            schemaVersion: 1,
            entries: entries.slice(
              index * rankingChunkSize,
              (index + 1) * rankingChunkSize,
            ),
          });
          if (existingChunk.exists()) {
            if (
              !sameGolfPayload(
                rankingChunkSchema.parse(existingChunk.data()),
                value,
              )
            )
              throw changedPublication();
          } else {
            await setDoc(ref, value);
          }
        }
        for (let index = 0; index < rankingPartCount; index += 1) {
          const ref = doc(publication, "teamParts", String(index));
          const existingPart = await getConfirmed(ref);
          const partSize = rankingChunkSize * rankingChunksPerPart;
          const value = rankingPartSchema.parse({
            schemaVersion: 1,
            entries: entries.slice(index * partSize, (index + 1) * partSize),
          });
          if (existingPart.exists()) {
            if (
              !sameGolfPayload(
                rankingPartSchema.parse(existingPart.data()),
                value,
              )
            )
              throw changedPublication();
          } else {
            await setDoc(ref, value);
          }
        }
        const audience = preview.visibility === "team" ? "team" : "coach";
        const ref = doc(publication, "audiences", audience);
        const existingAudience = await getConfirmed(ref);
        const value = rankingAudienceSchema.parse({
          ...fields,
          audienceType: audience,
          playerId: null,
          entries,
        });
        if (existingAudience.exists()) {
          const saved = rankingAudienceSchema.parse(
            timestampFields(existingAudience.data(), ["computedAt"]),
          );
          if (!sameGolfPayload(saved, value)) throw changedPublication();
        } else {
          await setDoc(ref, {
            ...value,
            computedAt: Timestamp.fromMillis(value.computedAt),
          });
        }
      }
    },

    async activate(release) {
      const { id, policy, previousPolicyId } = release;
      const publication = publicationRef(id);
      const state = stateRef(policy.seasonId);
      await runTransaction(db, async (transaction) => {
        const existing = await transaction.get(publication);
        if (existing.exists()) return;
        const teamSnapshot = await transaction.get(team);
        const currentTeam = teamSchema.parse(
          timestampFields(teamSnapshot.data(), ["createdAt", "updatedAt"]),
        );
        if (
          currentTeam.activeSeasonId !== policy.seasonId ||
          currentTeam.activePolicyId !== previousPolicyId ||
          currentTeam.updatedAt !== release.preview.teamUpdatedAt ||
          !rankingVisibilityAllowed(
            release.preview.visibility,
            currentTeam.rankingVisibility,
          )
        )
          throw changedPublication();
        transaction.set(policyRef(id), {
          ...policy,
          createdAt: serverTimestamp(),
        });
        transaction.set(publication, publicationFields(release));
        const { visibility, ranking } = release.preview;
        transaction.set(state, {
          schemaVersion: 2,
          activePublicationId: id,
          policyId: id,
          publishedAt: serverTimestamp(),
          sharing:
            visibility === "coachOnly"
              ? null
              : {
                  visibility,
                  computedAt: Timestamp.fromMillis(ranking.asOf),
                  policy: {
                    metric: policy.metric,
                    eligibleKinds: policy.eligibleKinds,
                    windowSize: policy.windowSize,
                    minimumRounds: policy.minimumRounds,
                  },
                },
        });
        transaction.update(team, {
          activePolicyId: id,
          updatedAt: serverTimestamp(),
        });
      });
      const receipt = await activeReceipt(policy.seasonId, id);
      if (
        !receipt ||
        receipt.sourceFingerprint !== release.preview.sourceFingerprint ||
        receipt.visibility !== release.preview.visibility ||
        receipt.publishedBy !== policy.createdBy
      )
        throw changedPublication();
      return receipt;
    },
  };
}

function publicationFields({
  id,
  preview,
  acknowledgedIncomplete,
  policy,
}: RankingRelease) {
  const { ranking } = preview;
  const { excluded } = ranking;
  return {
    schemaVersion: 1,
    seasonId: policy.seasonId,
    policyId: id,
    policyVersion: policy.version,
    rankingType: "overall",
    cohort: "Active team players",
    visibility: preview.visibility,
    computedAt: Timestamp.fromMillis(ranking.asOf),
    publishedAt: serverTimestamp(),
    publishedBy: policy.createdBy,
    eligibleCount: ranking.rankedCount,
    provisionalCount: ranking.provisionalCount,
    pendingSlotCount: excluded.pending,
    exclusionCounts: {
      missingSlots: preview.missingSlots,
      unlockedPlayedRounds: preview.unlockedPlayedRounds,
      cancelled: excluded.cancelled,
      nonCompleted: excluded.nonCompleted,
      missingRating: excluded.missingRating,
      outsideSelection:
        excluded.wrongLength + excluded.inactivePlayer + excluded.outsideCutoff,
    },
    acknowledgedIncomplete,
    sourceFingerprint: preview.sourceFingerprint,
    sourceCutoffLabel: new Date(ranking.asOf).toISOString(),
  };
}
