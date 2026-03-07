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
import type { Firestore, QuerySnapshot, Transaction } from "firebase/firestore";
import { ZodError } from "zod";
import type {
  DrillProgressRead,
  DrillResults,
} from "../../application/golf/drillResults";
import { GolfRepositoryError } from "../../application/golf/repositories";
import { drillSchema, drillVersionSchema } from "../../domain/golf/drill";
import {
  assignmentIdSchema,
  assignmentMemberId,
} from "../../domain/golf/drillAssignment";
import {
  drillResultIdSchema,
  drillResultInputSchema,
  drillResultRecordSchema,
  drillResultSourceSchema,
  measureDrillResult,
} from "../../domain/golf/drillResult";
import type {
  DrillResultRecord,
  DrillResultSource,
  DrillResultInput,
} from "../../domain/golf/drillResult";
import {
  documentIdSchema,
  localDateSchema,
  localGolfDate,
  sameGolfPayload,
} from "../../domain/golf/values";
import { seasonSchema, teamSchema } from "../../domain/identity/schemas";
import { decodeAssignment, decodeMember } from "./drillAssignments";
import { readIdentity } from "./identityConverters";
import { timestampFields } from "./timestamps";

const pageSize = 25;
const progressPageSize = 60;
const maxProgressPages = 60;
const audit = ["createdAt", "updatedAt"] as const;

function sessionConflict() {
  return new GolfRepositoryError(
    "conflict",
    "This session changed. Open the saved session and try again.",
  );
}

function sessionLocked(
  message = "This drill session is no longer open for changes.",
) {
  return new GolfRepositoryError("ineligible", message);
}

function decodeResult(id: string, raw: unknown): DrillResultRecord {
  return {
    ...drillResultRecordSchema.parse(timestampFields(raw, audit)),
    id: drillResultIdSchema.parse(id),
  };
}

function matchesSession(
  result: DrillResultRecord | null,
  uid: string,
  source: DrillResultSource,
  input: DrillResultInput,
  revision: number,
) {
  return result?.recordState === "active" &&
    result.playerId === uid &&
    result.revision === revision &&
    sameGolfPayload(result, { ...result, ...source }) &&
    result.performedOn === input.performedOn &&
    result.notes === input.notes &&
    (result.successes ?? result.strokes) === input.score
    ? result
    : null;
}

export function createDrillResults(
  db: Firestore,
  teamId: string,
  now = () => new Date(),
): DrillResults {
  const team = doc(db, "teams", documentIdSchema.parse(teamId));
  const results = collection(team, "drillResults");
  const resultRef = (id: string) => doc(results, drillResultIdSchema.parse(id));
  const activeSeasonResults = (seasonId: string) =>
    query(
      results,
      where("seasonId", "==", documentIdSchema.parse(seasonId)),
      where("recordState", "==", "active"),
    );
  const sameVersionResults = (
    seasonId: string,
    playerId: string,
    versionId: string,
  ) =>
    query(
      activeSeasonResults(seasonId),
      where("playerId", "==", documentIdSchema.parse(playerId)),
      where("versionId", "==", documentIdSchema.parse(versionId)),
    );

  async function getResult(id: string) {
    const snapshot = await getDocFromServer(resultRef(id));
    if (snapshot.metadata.hasPendingWrites) throw sessionConflict();
    return snapshot.exists() ? decodeResult(id, snapshot.data()) : null;
  }

  async function requireEligibleSession(
    transaction: Transaction,
    uid: string,
    source: DrillResultSource,
    date: string,
    creating: boolean,
  ) {
    const [teamDoc, seasonDoc, drillDoc] = await Promise.all([
      transaction.get(team),
      transaction.get(doc(team, "seasons", source.seasonId)),
      transaction.get(doc(team, "drills", source.drillId)),
    ]);
    const config = readIdentity(teamDoc, teamSchema);
    const season = readIdentity(seasonDoc, seasonSchema);
    if (
      config?.activeSeasonId !== source.seasonId ||
      season?.status !== "active"
    )
      throw sessionLocked("Sessions can be saved during their active season.");
    if (
      date < season.startsOn ||
      date > season.endsOn ||
      date > localGolfDate(now(), config.timezone)
    )
      throw sessionLocked("Choose a completed date within the active season.");
    const drill = drillDoc.exists()
      ? drillSchema.parse(timestampFields(drillDoc.data(), audit))
      : null;
    if (!drill?.active) throw sessionLocked();

    if (source.assignmentId === null) {
      if (!creating) return null;
      if (drill.currentVersionId !== source.versionId)
        throw sessionLocked(
          "The drill changed. Open its current version to log a session.",
        );
      const version = await transaction.get(
        doc(team, "drillVersions", source.versionId),
      );
      const protocol = version.exists()
        ? drillVersionSchema.parse(
            timestampFields(version.data(), ["createdAt"]),
          )
        : null;
      if (
        protocol?.drillId !== source.drillId ||
        protocol.title !== drill.title ||
        protocol.category !== drill.category
      )
        throw sessionLocked("This drill protocol needs review.");
      return protocol;
    }

    const [assignmentDoc, linkDoc] = await Promise.all([
      transaction.get(doc(team, "assignments", source.assignmentId)),
      transaction.get(
        doc(
          team,
          "assignmentMembers",
          assignmentMemberId(source.assignmentId, uid),
        ),
      ),
    ]);
    const assignment = assignmentDoc.exists()
      ? decodeAssignment(assignmentDoc.id, assignmentDoc.data())
      : null;
    const link = linkDoc.exists()
      ? decodeMember(linkDoc.id, linkDoc.data())
      : null;
    if (
      assignment?.status !== "active" ||
      link?.status !== "active" ||
      assignment.seasonId !== source.seasonId ||
      assignment.drillId !== source.drillId ||
      assignment.versionId !== source.versionId ||
      link.versionId !== source.versionId ||
      link.seasonId !== source.seasonId ||
      link.releaseNumber !== assignment.releaseNumber
    ) {
      throw sessionLocked(
        "The assignment is no longer open for your sessions.",
      );
    }
    if (date < assignment.startsOn)
      throw sessionLocked("Choose a date on or after the assignment starts.");
    return assignment.protocol;
  }

  function requireMeasurement(
    type: "successCount" | "strokeCount",
    attempts: number | null,
    score: number,
  ) {
    const measurement = measureDrillResult(type, attempts, score);
    if (!measurement.success) {
      throw sessionLocked(
        type === "successCount"
          ? "Enter a whole number of successes within the fixed attempts."
          : "Enter a positive whole number of strokes.",
      );
    }
    return measurement.data;
  }

  return {
    getResult,
    async readProgress(seasonId, scope) {
      const selection =
        "assignmentId" in scope
          ? query(
              activeSeasonResults(seasonId),
              where(
                "assignmentId",
                "==",
                assignmentIdSchema.parse(scope.assignmentId),
              ),
            )
          : sameVersionResults(seasonId, scope.playerId, scope.versionId);
      const ordered = query(
        selection,
        orderBy(documentId()),
        limit(progressPageSize),
      );
      const records: DrillProgressRead["records"] = [];
      let invalidCount = 0;
      let cursor: string | null = null;
      for (let index = 0; index < maxProgressPages; index += 1) {
        const page: QuerySnapshot = await getDocsFromServer(
          cursor === null ? ordered : query(ordered, startAfter(cursor)),
        );
        if (page.metadata.hasPendingWrites) throw sessionConflict();
        for (const snapshot of page.docs) {
          try {
            const record = decodeResult(snapshot.id, snapshot.data());
            if (
              record.recordState === "active" &&
              record.seasonId === seasonId &&
              ("assignmentId" in scope
                ? record.assignmentId === scope.assignmentId
                : record.playerId === scope.playerId &&
                  record.versionId === scope.versionId)
            )
              records.push(record);
            else invalidCount += 1;
          } catch (error) {
            if (!(error instanceof ZodError)) throw error;
            invalidCount += 1;
          }
        }
        const last = page.docs.at(-1);
        if (page.size < progressPageSize || !last)
          return { records, invalidCount, truncated: false };
        cursor = last.id;
      }
      return { records, invalidCount, truncated: true };
    },
    async hasSameDaySession(uid, source, date, exceptId) {
      const page = await getDocsFromServer(
        query(
          sameVersionResults(source.seasonId, uid, source.versionId),
          where("performedOn", "==", localDateSchema.parse(date)),
          limit(2),
        ),
      );
      if (page.metadata.hasPendingWrites) throw sessionConflict();
      return page.docs.some((snapshot) => snapshot.id !== exceptId);
    },
    async listPlayerResults(uid, seasonId, after) {
      const source = query(
        activeSeasonResults(seasonId),
        where("playerId", "==", documentIdSchema.parse(uid)),
        orderBy("performedOn", "desc"),
        orderBy(documentId(), "desc"),
        limit(pageSize),
      );
      const snapshots = await getDocsFromServer(
        after
          ? query(
              source,
              startAfter(
                localDateSchema.parse(after.date),
                drillResultIdSchema.parse(after.id),
              ),
            )
          : source,
      );
      if (snapshots.metadata.hasPendingWrites) throw sessionConflict();
      const records = [];
      let invalidCount = 0;
      for (const snapshot of snapshots.docs) {
        try {
          const record = decodeResult(snapshot.id, snapshot.data());
          if (
            record.recordState === "active" &&
            record.playerId === uid &&
            record.seasonId === seasonId
          )
            records.push(record);
          else invalidCount += 1;
        } catch (error) {
          if (!(error instanceof ZodError)) throw error;
          invalidCount += 1;
        }
      }
      const last = snapshots.docs.at(-1);
      const date = localDateSchema.safeParse(last?.get("performedOn"));
      return {
        records,
        invalidCount,
        nextCursor:
          snapshots.size === pageSize && last && date.success
            ? { date: date.data, id: last.id }
            : null,
      };
    },
    async saveResult(uid, id, suppliedSource, suppliedInput, expectedRevision) {
      documentIdSchema.parse(uid);
      const ref = resultRef(id);
      const source = drillResultSourceSchema.parse(suppliedSource);
      const input = drillResultInputSchema.parse(suppliedInput);
      const revision = (expectedRevision ?? 0) + 1;
      const values = {
        performedOn: input.performedOn,
        notes: input.notes,
        updatedAt: serverTimestamp(),
      };
      try {
        await runTransaction(db, async (transaction) => {
          if (expectedRevision === null) {
            const protocol = await requireEligibleSession(
              transaction,
              uid,
              source,
              input.performedOn,
              true,
            );
            if (!protocol) throw sessionLocked();
            const measurement = requireMeasurement(
              protocol.measurementType,
              protocol.attemptsRequired,
              input.score,
            );
            // An absent result has no owner field for the current player to read.
            transaction.set(ref, {
              ...source,
              ...values,
              ...measurement,
              drillTitle: protocol.title,
              playerId: uid,
              schemaVersion: 1,
              recordState: "active",
              revision,
              createdAt: serverTimestamp(),
              createdBy: uid,
            });
          } else {
            const snapshot = await transaction.get(ref);
            const saved = snapshot.exists()
              ? decodeResult(id, snapshot.data())
              : null;
            if (matchesSession(saved, uid, source, input, revision)) return;
            if (
              saved?.recordState !== "active" ||
              saved.playerId !== uid ||
              saved.revision !== expectedRevision ||
              !sameGolfPayload(saved, { ...saved, ...source })
            )
              throw sessionConflict();
            await requireEligibleSession(
              transaction,
              uid,
              source,
              input.performedOn,
              false,
            );
            const measurement = requireMeasurement(
              saved.measurementType,
              saved.attempts,
              input.score,
            );
            transaction.update(ref, {
              ...values,
              successes: measurement.successes,
              strokes: measurement.strokes,
              revision,
            });
          }
        });
      } catch (failure) {
        let observed: DrillResultRecord | null;
        try {
          observed = await getResult(id);
        } catch {
          // A failed owner-scoped reconciliation cannot disprove the original failure.
          throw failure;
        }
        const acknowledged = matchesSession(
          observed,
          uid,
          source,
          input,
          revision,
        );
        if (acknowledged) return acknowledged;
        if (observed && !(failure instanceof GolfRepositoryError))
          throw sessionConflict();
        throw failure;
      }
      const confirmed = matchesSession(
        await getResult(id),
        uid,
        source,
        input,
        revision,
      );
      if (!confirmed) throw sessionConflict();
      return confirmed;
    },
    async removeResult(uid, id, expectedRevision) {
      documentIdSchema.parse(uid);
      const ref = resultRef(id);
      await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(ref);
        const saved = snapshot.exists()
          ? decodeResult(id, snapshot.data())
          : null;
        if (!saved || saved.playerId !== uid) throw sessionConflict();
        if (
          saved.recordState === "deleted" &&
          saved.revision === expectedRevision + 1
        )
          return;
        if (
          saved.recordState !== "active" ||
          saved.revision !== expectedRevision
        )
          throw sessionConflict();
        await requireEligibleSession(
          transaction,
          uid,
          saved,
          saved.performedOn,
          false,
        );
        transaction.set(ref, {
          schemaVersion: 1,
          recordState: "deleted",
          playerId: uid,
          seasonId: saved.seasonId,
          createdAt: snapshot.get("createdAt"),
          createdBy: saved.createdBy,
          updatedAt: serverTimestamp(),
          revision: expectedRevision + 1,
        });
      });
    },
  };
}
