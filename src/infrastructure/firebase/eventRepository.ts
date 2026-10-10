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
import {
  canChangeEventStatus,
  eventInputSchema,
  eventRoundInputSchema,
  eventStatusSchema,
  expectedPlayerIdsSchema,
  lineupSchema,
  maxEventEntries,
} from "../../domain/golf/event";
import type { GolfEventRound } from "../../domain/golf/event";
import type { OfficialRound } from "../../domain/golf/round";
import {
  documentIdSchema,
  eventIdSchema,
  localDateSchema,
  officialRoundId,
  sameGolfPayload,
} from "../../domain/golf/values";
import {
  memberSchema,
  rosterSchema,
  seasonSchema,
  teamSchema,
} from "../../domain/identity/schemas";
import {
  firestoreEvent,
  firestoreEventEntries,
  firestoreEventRound,
  firestoreRound,
} from "./golfConverters";
import { readActiveTeeSnapshot } from "./courseLibrary";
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

function readOfficialSlot(
  id: string,
  data: unknown,
  round: GolfEventRound,
  kind: OfficialRound["kind"],
) {
  const slot = firestoreRound(id, data);
  if (
    slot.recordState !== "active" ||
    slot.kind !== kind ||
    slot.eventId !== round.eventId ||
    slot.eventRoundId !== round.id ||
    slot.seasonId !== round.seasonId
  )
    throw new GolfRepositoryError(
      "invalid-record",
      "The score slot couldn’t be matched to the saved round.",
    );
  return slot;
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
  const entriesRef = (id: string) =>
    doc(teamRef, "eventRoundEntries", eventIdSchema.parse(id));
  const slots = collection(teamRef, "rounds");
  const lineupRef = (id: string) =>
    doc(teamRef, "tournamentLineups", eventIdSchema.parse(id));

  async function writeLineup(
    tx: Transaction,
    roundId: string,
    ids: string[],
    version: number | null,
    locked = false,
  ) {
    const ref = lineupRef(roundId);
    const current = readIdentity(await tx.get(ref), lineupSchema);
    requireVersion(current, version);
    if (!ids.length) {
      if (current) tx.delete(ref);
      return;
    }
    const displayNames = await Promise.all(
      ids.map(async (id) => {
        const person = readIdentity(
          await tx.get(doc(teamRef, "roster", id)),
          rosterSchema,
          true,
        );
        if (!person || (!locked && !person.active))
          throw new GolfRepositoryError(
            "ineligible",
            "Check that each selected player is on the roster.",
          );
        return person.displayName;
      }),
    );
    tx.set(ref, {
      schemaVersion: 1,
      playerIds: ids,
      displayNames,
      updatedAt: serverTimestamp(),
    });
  }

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

  async function requireOpenSetup(
    transaction: Transaction,
    round: GolfEventRound,
  ) {
    if (round.status !== "open") {
      throw new GolfRepositoryError(
        "ineligible",
        "Reopen this round before changing its entries.",
      );
    }
    const event = await requireOpenEvent(transaction, round.eventId);
    if (event.seasonId !== round.seasonId) {
      throw new GolfRepositoryError(
        "invalid-record",
        "The event and round seasons don’t match.",
      );
    }
    await requireSeason(transaction, round.seasonId, round.playedOn);
    return event;
  }

  async function requireActivePlayer(
    transaction: Transaction,
    playerId: string,
  ) {
    const membership = readIdentity(
      await transaction.get(doc(teamRef, "members", playerId)),
      memberSchema,
      true,
    );
    if (membership?.role !== "player" || membership.status !== "active") {
      throw new GolfRepositoryError(
        "ineligible",
        "The selected player no longer has active team access.",
      );
    }
  }

  async function requireRound(transaction: Transaction, id: string) {
    const snapshot = await transaction.get(roundRef(id));
    if (!snapshot.exists()) {
      throw new GolfRepositoryError("conflict", "This round is unavailable.");
    }
    return firestoreEventRound(id, snapshot.data());
  }

  return {
    listTournaments(seasonId, cursor) {
      return readPage(
        query(
          events,
          where("seasonId", "==", documentIdSchema.parse(seasonId)),
          where("type", "==", "tournament"),
          orderBy(documentId()),
          limit(pageSize),
          ...(cursor ? [startAfter(eventIdSchema.parse(cursor))] : []),
        ),
        firestoreEvent,
        (last) => last.id,
      );
    },
    async getLineup(id) {
      return readIdentity(await getDocFromServer(lineupRef(id)), lineupSchema);
    },
    async postLineup(id, playerIds, roundVersion, lineupVersion) {
      const ids = playerIds.length
        ? expectedPlayerIdsSchema.parse(playerIds).sort()
        : [];
      await runTransaction(db, async (tx) => {
        const round = await requireRound(tx, id);
        requireVersion(round, roundVersion);
        const locked = round.setupLockedAt !== null;
        if (locked) {
          const saved = await tx.get(entriesRef(id));
          if (
            !saved.exists() ||
            !sameGolfPayload(
              firestoreEventEntries(saved.data()).expectedPlayerIds,
              ids,
            )
          )
            throw new GolfRepositoryError(
              "conflict",
              "Use the confirmed entries for this lineup.",
            );
          await requireSeason(tx, round.seasonId);
        } else {
          const event = await requireOpenSetup(tx, round);
          if (event.type !== "tournament")
            throw new GolfRepositoryError(
              "ineligible",
              "Only tournaments have shared lineups.",
            );
          await Promise.all(
            ids.map((player) => requireActivePlayer(tx, player)),
          );
        }
        await writeLineup(tx, id, ids, lineupVersion, locked);
      });
    },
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

    async getRound(id) {
      const record = await getDocFromServer(roundRef(id));
      return record.exists()
        ? firestoreEventRound(record.id, record.data())
        : null;
    },

    listScheduledRounds(from, through, cursor) {
      return readPage(
        query(
          rounds,
          where("playedOn", ">=", localDateSchema.parse(from)),
          where("playedOn", "<=", localDateSchema.parse(through)),
          orderBy("playedOn"),
          orderBy(documentId()),
          limit(pageSize),
          ...(cursor ? [startAfter(cursor.playedOn, cursor.id)] : []),
        ),
        firestoreEventRound,
        (last) => {
          const playedOn: unknown = last.get("playedOn");
          return typeof playedOn === "string"
            ? { playedOn, id: last.id }
            : null;
        },
      );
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
          ? await readActiveTeeSnapshot(transaction, teamRef, tee)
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

    async getRoundEntries(roundId) {
      const snapshot = await getDocFromServer(entriesRef(roundId));
      return snapshot.exists() ? firestoreEventEntries(snapshot.data()) : null;
    },

    async confirmRoundEntries(
      uid,
      roundId,
      playerIds,
      baseUpdatedAt,
      lineupVersion = null,
    ) {
      const expectedPlayerIds = expectedPlayerIdsSchema.parse(playerIds).sort();
      const ref = entriesRef(roundId);
      await runTransaction(db, async (transaction) => {
        const [round, existing] = await Promise.all([
          requireRound(transaction, roundId),
          transaction.get(ref),
        ]);
        if (existing.exists()) {
          const entries = firestoreEventEntries(existing.data());
          if (
            round.setupLockedAt === entries.confirmedAt &&
            sameGolfPayload(
              entries.expectedPlayerIds.toSorted(),
              expectedPlayerIds,
            )
          )
            return;
          throw new GolfRepositoryError(
            "conflict",
            "The entrant list was already confirmed. Reload the round to review it.",
          );
        }
        requireVersion(round, baseUpdatedAt);
        if (round.setupLockedAt !== null) {
          throw new GolfRepositoryError(
            "invalid-record",
            "This round is locked and its confirmed entrant list is unavailable.",
          );
        }
        const event = await requireOpenSetup(transaction, round);
        await Promise.all(
          expectedPlayerIds.map((playerId) =>
            requireActivePlayer(transaction, playerId),
          ),
        );
        if (event.type === "tournament") {
          await writeLineup(
            transaction,
            roundId,
            expectedPlayerIds,
            lineupVersion,
          );
        }
        transaction.set(ref, {
          schemaVersion: 1,
          expectedPlayerIds,
          confirmedBy: uid,
          confirmedAt: serverTimestamp(),
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        transaction.update(roundRef(roundId), {
          setupLockedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    },

    getConfirmedRoundSetup(roundId) {
      return runTransaction(db, async (transaction) => {
        const [round, snapshot] = await Promise.all([
          requireRound(transaction, roundId),
          transaction.get(entriesRef(roundId)),
        ]);
        const entries = snapshot.exists()
          ? firestoreEventEntries(snapshot.data())
          : null;
        if (!entries || round.setupLockedAt !== entries.confirmedAt)
          throw new GolfRepositoryError(
            "invalid-record",
            "The saved entrant list and round lock don’t match.",
          );
        return { round, entries };
      });
    },

    getOfficialSlots(round, kind, playerIds) {
      const players = expectedPlayerIdsSchema.parse(playerIds);
      return runTransaction(db, async (transaction) => {
        const saved = await Promise.all(
          players.map((playerId) =>
            transaction.get(
              doc(slots, officialRoundId(round.eventId, round.id, playerId)),
            ),
          ),
        );
        return saved.map((snapshot) =>
          readOfficialSlot(snapshot.id, snapshot.data(), round, kind),
        );
      });
    },

    async listOfficialSlots(round, kind) {
      const page = await getDocsFromServer(
        query(
          slots,
          where("eventRoundId", "==", round.id),
          where("kind", "==", kind),
          where("recordState", "==", "active"),
          orderBy("playerId"),
          orderBy(documentId()),
          limit(maxEventEntries),
        ),
      );
      const records: OfficialRound[] = [];
      let invalidCount = 0;
      for (const snapshot of page.docs) {
        try {
          records.push(
            readOfficialSlot(snapshot.id, snapshot.data(), round, kind),
          );
        } catch {
          invalidCount += 1;
        }
      }
      return { records, invalidCount };
    },

    async createOfficialSlot(uid, roundId, playerId) {
      await runTransaction(db, async (transaction) => {
        const round = await requireRound(transaction, roundId);
        const id = officialRoundId(round.eventId, round.id, playerId);
        const ref = doc(slots, id);
        const existing = await transaction.get(ref);
        if (existing.exists()) {
          const slot = firestoreRound(id, existing.data());
          if (
            slot.recordState === "active" &&
            slot.kind !== "practice" &&
            slot.seasonId === round.seasonId
          )
            return;
          throw new GolfRepositoryError(
            "invalid-record",
            "An existing slot needs review.",
          );
        }
        const stored = await transaction.get(entriesRef(round.id));
        const entries = stored.exists()
          ? firestoreEventEntries(stored.data())
          : null;
        if (
          !entries ||
          round.setupLockedAt !== entries.confirmedAt ||
          !entries.expectedPlayerIds.includes(playerId)
        ) {
          throw new GolfRepositoryError(
            "ineligible",
            "Confirm this player on the round’s entrant list before creating a slot.",
          );
        }
        const event = await requireOpenSetup(transaction, round);
        await requireActivePlayer(transaction, playerId);
        transaction.set(ref, {
          schemaVersion: 1,
          recordState: "active",
          playerId,
          seasonId: round.seasonId,
          kind: event.type,
          eventId: event.id,
          eventRoundId: round.id,
          eventSequence: round.sequence,
          playedOn: round.playedOn,
          courseSnapshot: round.courseSnapshot,
          groupAtPlay: null,
          result: {
            outcome: "pending",
            grossScore: null,
            source: "coach",
            confirmedAt: null,
            confirmedBy: null,
            externalKey: null,
          },
          resultRevision: 0,
          resultUpdatedAt: serverTimestamp(),
          lastCorrectionId: null,
          detail: { mode: "none" },
          detailRevision: 0,
          detailUpdatedAt: null,
          detailUpdatedBy: null,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    },
  };
}
