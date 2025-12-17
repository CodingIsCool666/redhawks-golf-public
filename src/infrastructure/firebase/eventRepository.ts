import {
  Timestamp,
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
  Firestore,
  Query,
  QueryDocumentSnapshot,
  Transaction,
} from "firebase/firestore";
import { GolfRepositoryError } from "../../application/golf/repositories";
import type { EventRepository } from "../../application/golf/repositories";
import { copyCourseSnapshot } from "../../domain/golf/course";
import {
  canChangeEventStatus,
  eventInputSchema,
  eventRoundInputSchema,
  eventStatusSchema,
} from "../../domain/golf/event";
import type { EventRoundInput } from "../../domain/golf/event";
import { documentIdSchema, eventIdSchema } from "../../domain/golf/values";
import { seasonSchema, teamSchema } from "../../domain/identity/schemas";
import {
  firestoreCourse,
  firestoreEvent,
  firestoreEventRound,
  firestoreTee,
  sameGolfPayload,
} from "./golfConverters";
import { readIdentity } from "./identityConverters";

const pageSize = 25;

async function readPage<T, C>(
  source: Query,
  decode: (id: string, data: unknown) => T,
  cursorFrom: (last: QueryDocumentSnapshot) => C | null,
) {
  const page = await getDocsFromServer(source);
  const records: T[] = [];
  let invalidCount = 0;
  for (const record of page.docs) {
    try {
      records.push(decode(record.id, record.data()));
    } catch {
      invalidCount += 1;
    }
  }
  const last = page.docs.at(-1);
  return {
    records,
    invalidCount,
    nextCursor: page.size === pageSize && last ? cursorFrom(last) : null,
  };
}

function requireVersion(
  record: { updatedAt: number } | null,
  expected: number | null,
) {
  if ((record?.updatedAt ?? null) !== expected) {
    throw new GolfRepositoryError(
      "conflict",
      "This setup changed. Reload it before saving.",
    );
  }
}

export function createEventRepository(
  db: Firestore,
  teamId: string,
): EventRepository {
  const teamRef = doc(db, "teams", documentIdSchema.parse(teamId));
  const events = collection(teamRef, "events");
  const rounds = collection(teamRef, "eventRounds");
  const eventRef = (id: string) => doc(events, eventIdSchema.parse(id));
  const roundRef = (id: string) => doc(rounds, eventIdSchema.parse(id));

  async function requireSeason(
    transaction: Transaction,
    seasonId: string,
    playedOn?: string,
  ) {
    const [team, season] = await Promise.all([
      transaction.get(teamRef),
      transaction.get(
        doc(teamRef, "seasons", documentIdSchema.parse(seasonId)),
      ),
    ]);
    const config = readIdentity(team, teamSchema);
    const seasonInfo = readIdentity(season, seasonSchema);
    if (
      config?.activeSeasonId !== seasonId ||
      seasonInfo?.status !== "active"
    ) {
      throw new GolfRepositoryError(
        "ineligible",
        "Event setup is available in the active season.",
      );
    }
    if (
      playedOn &&
      (playedOn < seasonInfo.startsOn || playedOn > seasonInfo.endsOn)
    ) {
      throw new GolfRepositoryError(
        "ineligible",
        "Choose a date within the active season.",
      );
    }
  }

  async function requireOpenEvent(transaction: Transaction, eventId: string) {
    const record = await transaction.get(eventRef(eventId));
    const event = record.exists()
      ? firestoreEvent(eventId, record.data())
      : null;
    if (event?.status !== "open") {
      throw new GolfRepositoryError(
        "ineligible",
        "Open the event before changing its rounds.",
      );
    }
    return event;
  }

  async function readTemplate(
    transaction: Transaction,
    selected: NonNullable<EventRoundInput["tee"]>,
  ) {
    const [courseDoc, teeDoc] = await Promise.all([
      transaction.get(doc(teamRef, "courses", selected.courseId)),
      transaction.get(doc(teamRef, "tees", selected.teeId)),
    ]);
    const course = courseDoc.exists()
      ? firestoreCourse(courseDoc.id, courseDoc.data())
      : null;
    const tee = teeDoc.exists() ? firestoreTee(teeDoc.id, teeDoc.data()) : null;
    if (
      !course?.active ||
      !tee?.active ||
      tee.courseId !== course.id ||
      !tee.segments[selected.segmentKey]
    ) {
      throw new GolfRepositoryError(
        "ineligible",
        "Choose an active course, tee and set of holes.",
      );
    }
    if (tee.version !== selected.teeVersion) {
      throw new GolfRepositoryError(
        "conflict",
        "This tee changed. Reload the course choices before saving.",
      );
    }
    return copyCourseSnapshot(course, tee, selected.segmentKey);
  }

  return {
    listEvents(seasonId, cursor) {
      return readPage(
        query(
          events,
          where("seasonId", "==", documentIdSchema.parse(seasonId)),
          orderBy("createdAt", "desc"),
          orderBy(documentId(), "desc"),
          limit(pageSize),
          ...(cursor
            ? [
                startAfter(
                  new Timestamp(cursor.seconds, cursor.nanoseconds),
                  eventIdSchema.parse(cursor.id),
                ),
              ]
            : []),
        ),
        firestoreEvent,
        (last) => {
          const value: unknown = last.get("createdAt");
          return value instanceof Timestamp
            ? {
                seconds: value.seconds,
                nanoseconds: value.nanoseconds,
                id: last.id,
              }
            : null;
        },
      );
    },

    async getEvent(id) {
      const record = await getDocFromServer(eventRef(id));
      return record.exists() ? firestoreEvent(record.id, record.data()) : null;
    },

    listRounds(eventId, cursor) {
      return readPage(
        query(
          rounds,
          where("eventId", "==", eventIdSchema.parse(eventId)),
          orderBy("sequence"),
          orderBy(documentId()),
          limit(pageSize),
          ...(cursor
            ? [startAfter(cursor.sequence, eventIdSchema.parse(cursor.id))]
            : []),
        ),
        firestoreEventRound,
        (last) => {
          const sequence: unknown = last.get("sequence");
          return typeof sequence === "number"
            ? { sequence, id: last.id }
            : null;
        },
      );
    },

    async saveEvent(uid, id, seasonId, values, baseUpdatedAt) {
      const input = eventInputSchema.parse(values);
      const ref = eventRef(id);
      await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(ref);
        const current = snapshot.exists()
          ? firestoreEvent(id, snapshot.data())
          : null;
        await requireSeason(transaction, seasonId);
        if (!current) {
          requireVersion(current, baseUpdatedAt);
          transaction.set(ref, {
            ...input,
            seasonId,
            format: "individualStrokePlay",
            status: "open",
            schemaVersion: 1,
            createdBy: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          return;
        }
        if (
          current.seasonId !== seasonId ||
          current.type !== input.type ||
          current.status !== "open"
        ) {
          throw new GolfRepositoryError(
            "ineligible",
            "Choose an open event in this season with the same event type.",
          );
        }
        if (current.name === input.name) return;
        requireVersion(current, baseUpdatedAt);
        transaction.update(ref, {
          name: input.name,
          updatedAt: serverTimestamp(),
        });
      });
    },

    async saveRound(uid, id, eventId, values, baseUpdatedAt) {
      const { sequence, playedOn, tee } = eventRoundInputSchema.parse(values);
      const ref = roundRef(id);
      await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(ref);
        const current = snapshot.exists()
          ? firestoreEventRound(id, snapshot.data())
          : null;
        const event = await requireOpenEvent(transaction, eventId);
        await requireSeason(transaction, event.seasonId, playedOn);
        if (
          current &&
          (current.eventId !== eventId ||
            current.seasonId !== event.seasonId ||
            current.status !== "open" ||
            current.setupLockedAt !== null)
        ) {
          throw new GolfRepositoryError(
            "ineligible",
            "Only an open, unlocked round can be edited.",
          );
        }
        const courseSnapshot = tee
          ? await readTemplate(transaction, tee)
          : current?.courseSnapshot;
        if (!courseSnapshot) {
          throw new GolfRepositoryError(
            "ineligible",
            "Select a tee before saving this round.",
          );
        }
        if (
          current &&
          current.sequence === sequence &&
          current.playedOn === playedOn &&
          sameGolfPayload(current.courseSnapshot, courseSnapshot)
        )
          return;
        requireVersion(current, baseUpdatedAt);
        const setup = {
          sequence,
          playedOn,
          courseSnapshot,
          updatedAt: serverTimestamp(),
        };
        if (current) transaction.update(ref, setup);
        else
          transaction.set(ref, {
            ...setup,
            eventId,
            seasonId: event.seasonId,
            setupLockedAt: null,
            status: "open",
            schemaVersion: 1,
            createdBy: uid,
            createdAt: serverTimestamp(),
          });
      });
    },

    async setStatus(target, next, baseUpdatedAt) {
      const status = eventStatusSchema.parse(next);
      const ref =
        target.kind === "event" ? eventRef(target.id) : roundRef(target.id);
      await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(ref);
        if (!snapshot.exists()) {
          throw new GolfRepositoryError(
            "conflict",
            "This event setup is unavailable.",
          );
        }
        const current =
          target.kind === "event"
            ? firestoreEvent(snapshot.id, snapshot.data())
            : firestoreEventRound(snapshot.id, snapshot.data());
        if (current.status === status) return;
        requireVersion(current, baseUpdatedAt);
        if (!canChangeEventStatus(current.status, status)) {
          throw new GolfRepositoryError(
            "ineligible",
            "Reopen this setup before applying a different status.",
          );
        }
        if ("eventId" in current)
          await requireOpenEvent(transaction, current.eventId);
        await requireSeason(transaction, current.seasonId);
        transaction.update(ref, { status, updatedAt: serverTimestamp() });
      });
    },
  };
}
