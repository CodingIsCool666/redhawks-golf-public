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
import type {
  DocumentReference,
  DocumentSnapshot,
  Firestore,
} from "firebase/firestore";
import { GolfRepositoryError } from "../../application/golf/repositories";
import type { OfficialRoundRepository } from "../../application/golf/repositories";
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
  firestoreEvent,
  firestoreEventRound,
  firestoreRound,
} from "./golfConverters";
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

  async function readOfficialRound(
    id: string,
    read: (ref: DocumentReference) => Promise<DocumentSnapshot>,
    ownerUid?: string,
  ): Promise<AssignedRound | null> {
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
    return { slot, event, eventRound };
  }

  return {
    async listPlayerSlots(uid, seasonId, cursor) {
      const scoped = query(
        rounds,
        where("playerId", "==", documentIdSchema.parse(uid)),
        where("seasonId", "==", documentIdSchema.parse(seasonId)),
        where("recordState", "==", "active"),
        where("kind", "in", ["tournament", "qualifier"]),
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
    },

    getAssignedRound(uid, id) {
      return readOfficialRound(
        id,
        getDocFromServer,
        documentIdSchema.parse(uid),
      );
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
        const [assigned, teamDoc, seasonDoc, memberDoc] = await Promise.all([
          readOfficialRound(
            submitted.roundId,
            (ref) => transaction.get(ref),
            uid,
          ),
          transaction.get(teamRef),
          transaction.get(doc(teamRef, "seasons", submitted.seasonId)),
          transaction.get(doc(teamRef, "members", uid)),
        ]);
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
        if (slot.supplemental.status === "invalid") {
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
        const part = slot.supplemental;
        if (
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
          detail: submitted.detail,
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
        const assigned = await readOfficialRound(roundId, (ref) =>
          transaction.get(ref),
        );
        if (!assigned) {
          throw new GolfRepositoryError(
            "conflict",
            "The score slot is unavailable.",
          );
        }
        const { slot, event, eventRound } = assigned;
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
  };
}
