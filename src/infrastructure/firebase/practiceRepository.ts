import {
  collection,
  doc,
  documentId,
  getDocFromServer,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  startAfter,
  where,
} from "firebase/firestore";
import type { Firestore, Transaction } from "firebase/firestore";
import { GolfRepositoryError } from "../../application/golf/repositories";
import type {
  PracticeCursor,
  PracticeRepository,
} from "../../application/golf/repositories";
import { practiceSubmissionSchema } from "../../domain/golf/round";
import type {
  PracticeRound,
  PracticeSubmission,
  RoundRecord,
} from "../../domain/golf/round";
import {
  documentIdSchema,
  localGolfDate,
  practiceIdSchema,
  sameGolfPayload,
} from "../../domain/golf/values";
import {
  memberSchema,
  seasonSchema,
  teamSchema,
} from "../../domain/identity/schemas";
import { firestoreRound, firestoreScorecard } from "./golfConverters";
import { readIdentity } from "./identityConverters";

const pageSize = 25;

function practiceValues(input: PracticeSubmission) {
  return {
    playedOn: input.playedOn,
    courseSnapshot: input.courseSnapshot,
    detail: input.detail,
    result: {
      outcome: "completed",
      source: "player",
      grossScore: input.detail.reportedGross,
      confirmedAt: null,
      confirmedBy: null,
      externalKey: null,
    },
    resultRevision: (input.baseResultRevision ?? 0) + 1,
    detailRevision: (input.baseDetailRevision ?? 0) + 1,
  };
}

function isPracticeSubmissionRound(
  round: RoundRecord | null,
  input: PracticeSubmission,
): round is PracticeRound {
  return (
    round?.recordState === "active" &&
    round.kind === "practice" &&
    round.id === input.roundId &&
    round.playerId === input.playerId &&
    round.seasonId === input.seasonId
  );
}

function isAtBaseRevision(
  round: RoundRecord | null,
  input: PracticeSubmission,
) {
  return (
    isPracticeSubmissionRound(round, input) &&
    round.resultRevision === input.baseResultRevision &&
    round.detailRevision === input.baseDetailRevision
  );
}

function matchesSubmission(round: RoundRecord, input: PracticeSubmission) {
  if (!isPracticeSubmissionRound(round, input)) return false;
  return sameGolfPayload(
    {
      playedOn: round.playedOn,
      courseSnapshot: round.courseSnapshot,
      detail: round.detail,
      result: round.result,
      resultRevision: round.resultRevision,
      detailRevision: round.detailRevision,
    },
    practiceValues(input),
  );
}

export function createPracticeRepository(
  db: Firestore,
  teamId: string,
  now: () => Date = () => new Date(),
): PracticeRepository {
  const teamRef = doc(db, "teams", documentIdSchema.parse(teamId));
  const rounds = collection(teamRef, "rounds");
  const roundRef = (id: string) => doc(rounds, practiceIdSchema.parse(id));

  async function requireActiveSeason(
    transaction: Transaction,
    uid: string,
    seasonId: string,
  ) {
    const team = readIdentity(await transaction.get(teamRef), teamSchema);
    const member = readIdentity(
      await transaction.get(doc(teamRef, "members", uid)),
      memberSchema,
      true,
    );
    const season = readIdentity(
      await transaction.get(doc(teamRef, "seasons", seasonId)),
      seasonSchema,
    );
    if (
      !team ||
      team.activeSeasonId !== seasonId ||
      season?.status !== "active" ||
      member?.role !== "player" ||
      member.status !== "active"
    ) {
      throw new GolfRepositoryError(
        "ineligible",
        "Only active players can change rounds in the active season.",
      );
    }
    return { team, season };
  }

  async function getPractice(id: string) {
    const snapshot = await getDocFromServer(roundRef(id));
    if (snapshot.metadata.hasPendingWrites)
      throw new GolfRepositoryError(
        "conflict",
        "Round changes are still pending.",
      );
    return snapshot.exists()
      ? firestoreRound(snapshot.id, snapshot.data())
      : null;
  }

  return {
    getPractice,
    async listPractice(seasonId, playerId, cursor: PracticeCursor | null) {
      const scoped = query(
        rounds,
        where("seasonId", "==", documentIdSchema.parse(seasonId)),
        where("recordState", "==", "active"),
        where("kind", "==", "practice"),
        ...(playerId === null
          ? []
          : [where("playerId", "==", documentIdSchema.parse(playerId))]),
        orderBy("playedOn", "desc"),
        orderBy(documentId(), "desc"),
        limit(pageSize),
      );
      const page = await getDocsFromServer(
        cursor ? query(scoped, startAfter(cursor.playedOn, cursor.id)) : scoped,
      );
      const records: PracticeRound[] = [];
      let invalidCount = 0;
      for (const row of page.docs) {
        try {
          const round = firestoreRound(row.id, row.data());
          if (
            round.recordState === "active" &&
            round.kind === "practice" &&
            !row.metadata.hasPendingWrites
          )
            records.push(round);
          else invalidCount += 1;
        } catch {
          invalidCount += 1;
        }
      }
      const last = page.docs.at(-1);
      const lastDate: unknown = last?.get("playedOn");
      return {
        records,
        invalidCount,
        nextCursor:
          page.size === pageSize && last && typeof lastDate === "string"
            ? { playedOn: lastDate, id: last.id }
            : null,
      };
    },
    async savePractice(uid, input) {
      const submission = practiceSubmissionSchema.parse(input);
      if (uid !== submission.playerId)
        throw new GolfRepositoryError(
          "ineligible",
          "A player can only submit their own practice round.",
        );
      const ref = roundRef(submission.roundId);
      const stable = practiceValues(submission);
      try {
        await runTransaction(db, async (transaction) => {
          const { team, season } = await requireActiveSeason(
            transaction,
            uid,
            submission.seasonId,
          );
          if (
            submission.playedOn < season.startsOn ||
            submission.playedOn > season.endsOn ||
            submission.playedOn > localGolfDate(now(), team.timezone)
          ) {
            throw new GolfRepositoryError(
              "ineligible",
              "Choose a completed date in the active season.",
            );
          }
          const write = {
            ...stable,
            detail: firestoreScorecard(
              stable.detail,
              stable.courseSnapshot.holeNumbers,
            ),
            resultUpdatedAt: serverTimestamp(),
            detailUpdatedAt: serverTimestamp(),
            detailUpdatedBy: uid,
            updatedAt: serverTimestamp(),
          };
          if (submission.baseResultRevision === null) {
            // A new round has no stored owner, so an owner-scoped read of its absent ID would fail.
            transaction.set(ref, {
              ...write,
              schemaVersion: 1,
              recordState: "active",
              kind: "practice",
              playerId: uid,
              seasonId: submission.seasonId,
              eventId: null,
              eventRoundId: null,
              eventSequence: null,
              groupAtPlay: null,
              lastCorrectionId: null,
              createdAt: serverTimestamp(),
              createdBy: uid,
            });
            return;
          }
          const existing = await transaction.get(ref);
          const current = existing.exists()
            ? firestoreRound(existing.id, existing.data())
            : null;
          if (current && matchesSubmission(current, submission)) return;
          if (!isAtBaseRevision(current, submission)) {
            throw new GolfRepositoryError(
              "conflict",
              "The round changed. Reload it before editing.",
            );
          }
          transaction.update(ref, write);
        });
      } catch (error) {
        if (error instanceof GolfRepositoryError) throw error;
        let observed: RoundRecord | null;
        try {
          observed = await getPractice(submission.roundId);
        } catch {
          // The original failure is authoritative if an owner-scoped reconciliation read also fails.
          throw error;
        }
        if (!observed || isAtBaseRevision(observed, submission)) throw error;
        if (matchesSubmission(observed, submission)) return;
        throw new GolfRepositoryError(
          "conflict",
          "The round ID is already in use or has been removed.",
        );
      }
    },
    async removePractice(
      uid,
      roundId,
      seasonId,
      resultRevision,
      detailRevision,
    ) {
      const ref = roundRef(roundId);
      await runTransaction(db, async (transaction) => {
        await requireActiveSeason(
          transaction,
          uid,
          documentIdSchema.parse(seasonId),
        );
        const snapshot = await transaction.get(ref);
        const record = snapshot.exists()
          ? firestoreRound(snapshot.id, snapshot.data())
          : null;
        if (
          !record ||
          record.playerId !== uid ||
          record.seasonId !== seasonId
        ) {
          throw new GolfRepositoryError(
            "conflict",
            "The round is unavailable.",
          );
        }
        if (record.recordState === "deleted") return;
        if (
          record.kind !== "practice" ||
          record.resultRevision !== resultRevision ||
          record.detailRevision !== detailRevision
        ) {
          throw new GolfRepositoryError(
            "conflict",
            "The round changed. Reload it before removing it.",
          );
        }
        transaction.set(ref, {
          schemaVersion: 1,
          recordState: "deleted",
          kind: "practice",
          playerId: uid,
          seasonId,
          deletedAt: serverTimestamp(),
        });
      });
    },
  };
}
