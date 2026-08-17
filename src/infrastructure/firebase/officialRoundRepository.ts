import {
  collection,
  doc,
  documentId,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  startAfter,
  where,
} from "firebase/firestore";
import type {
  DocumentReference,
  DocumentSnapshot,
  Firestore,
} from "firebase/firestore";
import { GolfRepositoryError } from "../../application/golf/repositories";
import type {
  OfficialRoundRepository,
  PracticeCursor,
} from "../../application/golf/repositories";
import {
  correctionId,
  officialCorrectionInputSchema,
} from "../../domain/golf/correction";
import type { OfficialCorrection } from "../../domain/golf/correction";
import { canRecordOfficialDetail } from "../../domain/golf/event";
import type { AssignedRound } from "../../domain/golf/event";
import {
  coachResultInputSchema,
  officialDetailSubmissionSchema,
} from "../../domain/golf/round";
import type { OfficialRound } from "../../domain/golf/round";
import {
  documentIdSchema,
  localGolfDate,
  officialRoundIdSchema,
  sameGolfPayload,
} from "../../domain/golf/values";
import {
  memberSchema,
  seasonSchema,
  teamSchema,
} from "../../domain/identity/schemas";
import {
  firestoreCorrection,
  firestoreEvent,
  firestoreEventRound,
  firestoreRound,
  firestoreScorecard,
} from "./golfConverters";
import { readActiveTeeSnapshot } from "./courseLibrary";
import { readIdentity } from "./identityConverters";

const pageSize = 25;

export function createOfficialRoundRepository(
  db: Firestore,
  teamId: string,
  now: () => Date = () => new Date(),
): OfficialRoundRepository {
  const teamRef = doc(db, "teams", documentIdSchema.parse(teamId));
  const rounds = collection(teamRef, "rounds");
  const roundRef = (id: string) => doc(rounds, officialRoundIdSchema.parse(id));
  const correctionsRef = (id: string) =>
    collection(roundRef(id), "corrections");

  async function readOfficialRound(
    id: string,
    read: (ref: DocumentReference) => Promise<DocumentSnapshot>,
    ownerUid?: string,
  ): Promise<{ assigned: AssignedRound; rawResult: unknown } | null> {
    const snapshot = await read(roundRef(id));
    if (!snapshot.exists()) return null;
    const slot = firestoreRound(id, snapshot.data());
    if (slot.recordState !== "active" || slot.kind === "practice") {
      throw new GolfRepositoryError(
        "invalid-record",
        "This official slot needs coach review.",
      );
    }
    if (ownerUid !== undefined && slot.playerId !== ownerUid) {
      throw new GolfRepositoryError(
        "ineligible",
        "Only the assigned player can open this scorecard.",
      );
    }
    const [eventDoc, roundDoc] = await Promise.all([
      read(doc(teamRef, "events", slot.eventId)),
      read(doc(teamRef, "eventRounds", slot.eventRoundId)),
    ]);
    const event = eventDoc.exists()
      ? firestoreEvent(eventDoc.id, eventDoc.data())
      : null;
    const eventRound = roundDoc.exists()
      ? firestoreEventRound(roundDoc.id, roundDoc.data())
      : null;
    if (
      !event ||
      !eventRound ||
      slot.seasonId !== event.seasonId ||
      slot.kind !== event.type ||
      eventRound.seasonId !== event.seasonId ||
      eventRound.eventId !== event.id ||
      eventRound.setupLockedAt === null ||
      slot.eventSequence !== eventRound.sequence
    ) {
      throw new GolfRepositoryError(
        "invalid-record",
        "This assigned round needs coach review.",
      );
    }
    return {
      assigned: { slot, event, eventRound },
      rawResult: snapshot.get("result"),
    };
  }

  async function listSlots(
    seasonId: string,
    kind: OfficialRound["kind"] | null,
    playerId: string | null,
    cursor: PracticeCursor | null,
  ) {
    const scoped = query(
      rounds,
      ...(playerId === null
        ? []
        : [where("playerId", "==", documentIdSchema.parse(playerId))]),
      where("seasonId", "==", documentIdSchema.parse(seasonId)),
      where("recordState", "==", "active"),
      kind === null
        ? where("kind", "in", ["tournament", "qualifier"])
        : where("kind", "==", kind),
      orderBy("playedOn", "desc"),
      orderBy(documentId(), "desc"),
      limit(pageSize),
    );
    const page = await getDocsFromServer(
      cursor ? query(scoped, startAfter(cursor.playedOn, cursor.id)) : scoped,
    );
    const records: OfficialRound[] = [];
    let invalidCount = 0;
    for (const row of page.docs) {
      try {
        const slot = firestoreRound(row.id, row.data());
        if (
          slot.recordState === "active" &&
          slot.kind !== "practice" &&
          !row.metadata.hasPendingWrites
        ) {
          records.push(slot);
        } else {
          invalidCount += 1;
        }
      } catch {
        invalidCount += 1;
      }
    }
    const last = page.docs.at(-1);
    const playedOn: unknown = last?.get("playedOn");
    return {
      records,
      invalidCount,
      nextCursor:
        page.size === pageSize && last && typeof playedOn === "string"
          ? { playedOn, id: last.id }
          : null,
    };
  }

  return {
    listPlayerSlots(uid, seasonId, cursor) {
      return listSlots(seasonId, null, uid, cursor);
    },

    listOfficialRounds(seasonId, kind, playerId, cursor) {
      return listSlots(seasonId, kind, playerId, cursor);
    },

    getAssignedRound(uid, id) {
      const owner = documentIdSchema.parse(uid);
      return runTransaction(db, async (transaction) => {
        const current = await readOfficialRound(
          id,
          (ref) => transaction.get(ref),
          owner,
        );
        return current?.assigned ?? null;
      });
    },

    async saveDetail(uid, input) {
      const submitted = officialDetailSubmissionSchema.parse(input);
      if (submitted.playerId !== uid) {
        throw new GolfRepositoryError(
          "ineligible",
          "Only the assigned player can save this scorecard.",
        );
      }
      await runTransaction(db, async (transaction) => {
        const [current, teamDoc, seasonDoc, memberDoc] = await Promise.all([
          readOfficialRound(
            submitted.roundId,
            (ref) => transaction.get(ref),
            uid,
          ),
          transaction.get(teamRef),
          transaction.get(doc(teamRef, "seasons", submitted.seasonId)),
          transaction.get(doc(teamRef, "members", uid)),
        ]);
        const assigned = current?.assigned;
        const team = readIdentity(teamDoc, teamSchema);
        const season = readIdentity(seasonDoc, seasonSchema);
        const member = readIdentity(memberDoc, memberSchema, true);
        if (
          !assigned ||
          !team ||
          season?.status !== "active" ||
          member?.role !== "player" ||
          member.status !== "active" ||
          submitted.seasonId !== assigned.slot.seasonId
        ) {
          throw new GolfRepositoryError(
            "ineligible",
            "This scorecard is unavailable in the active season.",
          );
        }
        const { slot } = assigned;
        const part = slot.supplemental;
        if (part.detailRevision === null) {
          throw new GolfRepositoryError(
            "invalid-record",
            "The previous scorecard needs coach review.",
          );
        }
        if (
          slot.playedOn !== submitted.playedOn ||
          !sameGolfPayload(slot.courseSnapshot, submitted.courseSnapshot)
        ) {
          throw new GolfRepositoryError(
            "conflict",
            "The round setup changed. Review the coach’s setup before saving.",
          );
        }
        if (
          part.status !== "invalid" &&
          part.detailRevision === submitted.baseDetailRevision + 1 &&
          sameGolfPayload(part.detail, submitted.detail)
        )
          return;
        if (part.detailRevision !== submitted.baseDetailRevision) {
          throw new GolfRepositoryError(
            "conflict",
            "The scorecard changed. Review the saved scorecard before saving.",
          );
        }
        if (
          !canRecordOfficialDetail(
            assigned,
            team.activeSeasonId,
            localGolfDate(now(), team.timezone),
          ) ||
          slot.playedOn < season.startsOn ||
          slot.playedOn > season.endsOn
        ) {
          throw new GolfRepositoryError(
            "ineligible",
            "Scorecards are available after play for eligible rounds in the active season.",
          );
        }
        if (
          slot.resultRevision !== submitted.baseResultRevision &&
          slot.result.outcome === "completed" &&
          slot.result.grossScore !== submitted.detail.reportedGross
        ) {
          throw new GolfRepositoryError(
            "conflict",
            "Your coach confirmed a different total. Review both scores before saving.",
          );
        }
        transaction.update(roundRef(slot.id), {
          detail: firestoreScorecard(
            submitted.detail,
            slot.courseSnapshot.holeNumbers,
          ),
          detailRevision: part.detailRevision + 1,
          detailUpdatedAt: serverTimestamp(),
          detailUpdatedBy: uid,
          updatedAt: serverTimestamp(),
        });
      });
    },

    async confirmResult(uid, roundId, input) {
      const desired = coachResultInputSchema.parse(input);
      await runTransaction(db, async (transaction) => {
        const current = await readOfficialRound(roundId, (ref) =>
          transaction.get(ref),
        );
        if (!current) {
          throw new GolfRepositoryError(
            "conflict",
            "The score slot is unavailable.",
          );
        }
        const { slot, event, eventRound } = current.assigned;
        if (slot.resultRevision !== 0 || slot.result.outcome !== "pending") {
          if (
            slot.resultRevision === 1 &&
            slot.result.source === "coach" &&
            slot.result.outcome === desired.outcome &&
            slot.result.grossScore === desired.grossScore
          )
            return;
          throw new GolfRepositoryError(
            "conflict",
            "This result has already been confirmed. Reload the grid to review it.",
          );
        }
        const [teamDoc, seasonDoc, memberDoc] = await Promise.all([
          transaction.get(teamRef),
          transaction.get(doc(teamRef, "seasons", slot.seasonId)),
          transaction.get(doc(teamRef, "members", documentIdSchema.parse(uid))),
        ]);
        const team = readIdentity(teamDoc, teamSchema);
        const season = readIdentity(seasonDoc, seasonSchema);
        const member = readIdentity(memberDoc, memberSchema, true);
        if (
          !team ||
          team.activeSeasonId !== slot.seasonId ||
          season?.status !== "active" ||
          member?.role !== "coach" ||
          member.status !== "active" ||
          event.status !== "open" ||
          eventRound.status !== "open" ||
          slot.playedOn < season.startsOn ||
          slot.playedOn > season.endsOn ||
          slot.playedOn > localGolfDate(now(), team.timezone)
        ) {
          throw new GolfRepositoryError(
            "ineligible",
            "Confirm results after play in an open round in the active season.",
          );
        }
        transaction.update(roundRef(roundId), {
          result: {
            ...desired,
            source: "coach",
            externalKey: null,
            confirmedAt: serverTimestamp(),
            confirmedBy: uid,
          },
          resultRevision: 1,
          resultUpdatedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    },

    getCorrectionReceipt(roundId, resultRevision) {
      const ref = roundRef(roundId);
      const audit = doc(correctionsRef(roundId), correctionId(resultRevision));
      return runTransaction(db, async (transaction) => {
        const [current, record] = await Promise.all([
          transaction.get(ref),
          transaction.get(audit),
        ]);
        if (!current.exists() || !record.exists()) {
          throw new GolfRepositoryError(
            "invalid-record",
            "The saved score or its correction is missing.",
          );
        }
        const slot = firestoreRound(roundId, current.data());
        const correction = firestoreCorrection(
          audit.id,
          roundId,
          record.data(),
        );
        // A later correction may already have advanced the score.
        if (
          slot.recordState !== "active" ||
          slot.kind === "practice" ||
          slot.result.outcome === "pending" ||
          slot.resultRevision < resultRevision ||
          slot.lastCorrectionId !== correctionId(slot.resultRevision) ||
          (slot.resultRevision === resultRevision &&
            (slot.playedOn !== correction.newPlayedOn ||
              !sameGolfPayload(slot.result, correction.newResult) ||
              (correction.newSnapshot !== null &&
                !sameGolfPayload(slot.courseSnapshot, correction.newSnapshot))))
        ) {
          throw new GolfRepositoryError(
            "invalid-record",
            "The saved score and correction don’t match.",
          );
        }
        return { slot, correction };
      });
    },

    async listCorrections(roundId, beforeRevision) {
      const source = query(
        correctionsRef(roundId),
        orderBy("resultRevision", "desc"),
        limit(pageSize),
      );
      const page = await getDocsFromServer(
        beforeRevision === null
          ? source
          : query(source, startAfter(beforeRevision)),
      );
      const records: OfficialCorrection[] = [];
      let invalidCount = 0;
      for (const row of page.docs) {
        try {
          records.push(firestoreCorrection(row.id, roundId, row.data()));
        } catch {
          invalidCount += 1;
        }
      }
      const revision: unknown = page.docs.at(-1)?.get("resultRevision");
      return {
        records,
        invalidCount,
        nextCursor:
          page.size === pageSize && typeof revision === "number"
            ? revision
            : null,
      };
    },

    async correctResult(uid, roundId, input) {
      const desired = officialCorrectionInputSchema.parse(input);
      const resultRevision = desired.baseResultRevision + 1;
      const auditRef = doc(
        correctionsRef(roundId),
        correctionId(resultRevision),
      );
      await runTransaction(db, async (transaction) => {
        const current = await readOfficialRound(roundId, (ref) =>
          transaction.get(ref),
        );
        if (!current)
          throw new GolfRepositoryError(
            "conflict",
            "This score slot is unavailable.",
          );
        const { slot, event, eventRound } = current.assigned;
        if (slot.resultRevision !== desired.baseResultRevision) {
          if (
            slot.resultRevision === resultRevision &&
            slot.lastCorrectionId === auditRef.id &&
            slot.result.outcome === desired.result.outcome &&
            slot.result.grossScore === desired.result.grossScore &&
            slot.playedOn === desired.playedOn
          ) {
            const existing = await transaction.get(auditRef);
            if (existing.exists()) {
              const audit = firestoreCorrection(
                auditRef.id,
                roundId,
                existing.data(),
              );
              const selection = desired.tee;
              const matchesTee =
                selection === null
                  ? audit.newSnapshot === null
                  : slot.courseSnapshot.courseId === selection.courseId &&
                    slot.courseSnapshot.teeId === selection.teeId &&
                    slot.courseSnapshot.teeVersion === selection.teeVersion &&
                    slot.courseSnapshot.segmentKey === selection.segmentKey;
              if (
                audit.correctedBy === uid &&
                audit.reason === desired.reason &&
                matchesTee
              )
                return;
            }
          }
          throw new GolfRepositoryError(
            "conflict",
            "This result changed. Reopen the correction to review the latest version.",
          );
        }
        const [teamDoc, seasonDoc, memberDoc] = await Promise.all([
          transaction.get(teamRef),
          transaction.get(doc(teamRef, "seasons", slot.seasonId)),
          transaction.get(doc(teamRef, "members", documentIdSchema.parse(uid))),
        ]);
        const team = readIdentity(teamDoc, teamSchema);
        const season = readIdentity(seasonDoc, seasonSchema);
        const member = readIdentity(memberDoc, memberSchema, true);
        if (
          !team ||
          !season ||
          (season.status === "active" &&
            team.activeSeasonId !== slot.seasonId) ||
          member?.role !== "coach" ||
          member.status !== "active" ||
          slot.result.outcome === "pending" ||
          event.status === "cancelled" ||
          eventRound.status === "cancelled"
        ) {
          throw new GolfRepositoryError(
            "ineligible",
            "Review and correct a confirmed result in an eligible event.",
          );
        }
        if (
          desired.playedOn < season.startsOn ||
          desired.playedOn > season.endsOn ||
          desired.playedOn > localGolfDate(now(), team.timezone)
        ) {
          throw new GolfRepositoryError(
            "ineligible",
            "Choose a played date within this round’s season.",
          );
        }
        const snapshot = desired.tee
          ? await readActiveTeeSnapshot(transaction, teamRef, desired.tee)
          : slot.courseSnapshot;
        const snapshotChanged = !sameGolfPayload(snapshot, slot.courseSnapshot);
        const resultChanged =
          slot.result.outcome !== desired.result.outcome ||
          slot.result.grossScore !== desired.result.grossScore;
        if (
          !snapshotChanged &&
          !resultChanged &&
          slot.playedOn === desired.playedOn
        ) {
          throw new GolfRepositoryError(
            "ineligible",
            "Change the result, date or tee before saving a correction.",
          );
        }
        const result = resultChanged
          ? {
              ...desired.result,
              source: slot.result.source,
              externalKey: slot.result.externalKey,
              confirmedAt: serverTimestamp(),
              confirmedBy: uid,
            }
          : current.rawResult;
        transaction.set(auditRef, {
          schemaVersion: 1,
          roundId,
          resultRevision,
          oldResult: current.rawResult,
          newResult: result,
          oldSnapshot: snapshotChanged ? slot.courseSnapshot : null,
          newSnapshot: snapshotChanged ? snapshot : null,
          oldPlayedOn: slot.playedOn,
          newPlayedOn: desired.playedOn,
          reason: desired.reason,
          correctedBy: uid,
          correctedAt: serverTimestamp(),
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        transaction.update(roundRef(roundId), {
          ...(resultChanged ? { result } : {}),
          playedOn: desired.playedOn,
          courseSnapshot: snapshot,
          resultRevision,
          lastCorrectionId: auditRef.id,
          resultUpdatedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    },
  };
}
