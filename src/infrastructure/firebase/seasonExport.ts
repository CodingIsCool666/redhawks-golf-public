import {
  collection,
  doc,
  documentId,
  getDocFromServer,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  startAfter,
  Timestamp,
  where,
} from "firebase/firestore";
import type {
  DocumentSnapshot,
  Firestore,
  Query,
  QueryDocumentSnapshot,
} from "firebase/firestore";
import {
  SeasonExportError,
  type ExportAccount,
  type ExportSelection,
  type SeasonExportService,
} from "../../application/golf/seasonExport";
import { drillSchema, drillVersionSchema } from "../../domain/golf/drill";
import {
  drillResultIdSchema,
  drillResultSchema,
} from "../../domain/golf/drillResult";
import { rankingPolicySchema } from "../../domain/golf/ranking";
import type { ActiveRound } from "../../domain/golf/round";
import { roundsCsv } from "../../domain/golf/seasonExport";
import { documentIdSchema } from "../../domain/golf/values";
import {
  memberSchema,
  seasonSchema,
  teamSchema,
} from "../../domain/identity/schemas";
import { decodeAssignment, decodeMember } from "./drillAssignments";
import {
  firestoreCorrection,
  firestoreCourse,
  firestoreEvent,
  firestoreEventRound,
  firestoreEventEntries,
  firestoreRound,
  firestoreTee,
} from "./golfConverters";
import { decodeIdentity, readIdentity } from "./identityConverters";
import { timestampFields } from "./timestamps";

const pageSize = 25;
const auditTimes = ["createdAt", "updatedAt"] as const;
const roundKinds: ActiveRound["kind"][] = [
  "practice",
  "tournament",
  "qualifier",
];

type Json = null | boolean | string | number | Json[] | { [key: string]: Json };
type PortableRecord = { id: string; data: Json };
type DecodedRound = { snapshot: QueryDocumentSnapshot; round: ActiveRound };

function portableValue(value: unknown): Json {
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value instanceof Timestamp) {
    const date = new Date(value.seconds * 1_000).toISOString();
    return date.replace(
      ".000Z",
      `.${String(value.nanoseconds).padStart(9, "0")}Z`,
    );
  }
  if (Array.isArray(value)) return value.map(portableValue);
  if (
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, portableValue(child)]),
    );
  }
  throw new SeasonExportError("invalid-record");
}

function checkedData<T>(decode: () => T) {
  try {
    return decode();
  } catch {
    throw new SeasonExportError("invalid-record");
  }
}

function packRecord(
  snapshot: DocumentSnapshot,
  validate: (id: string, raw: unknown) => unknown,
): PortableRecord {
  const raw: unknown = snapshot.data();
  checkedData(() => validate(snapshot.id, raw));
  return { id: snapshot.id, data: portableValue(raw) };
}

async function readPages(source: Query, signal: AbortSignal) {
  const result: QueryDocumentSnapshot[] = [];
  const ids = new Set<string>();
  let current = query(source, limit(pageSize));
  while (true) {
    signal.throwIfAborted();
    const page = await getDocsFromServer(current);
    if (page.metadata.hasPendingWrites)
      throw new SeasonExportError("invalid-record");
    for (const record of page.docs) {
      if (ids.has(record.id)) throw new SeasonExportError("invalid-record");
      result.push(record);
      ids.add(record.id);
    }
    const last = page.docs.at(-1);
    if (!last || page.size < pageSize) return result;
    current = query(source, startAfter(last), limit(pageSize));
  }
}

function drillResultRecord(id: string, raw: unknown) {
  return {
    ...drillResultSchema.parse(timestampFields(raw, auditTimes)),
    id: drillResultIdSchema.parse(id),
  };
}

export function createSeasonExportService(
  db: Firestore,
  teamId: string,
): SeasonExportService {
  const team = doc(db, "teams", teamId);
  const seasons = collection(team, "seasons");

  async function requireMembership(
    account: ExportAccount,
    signal: AbortSignal,
  ) {
    signal.throwIfAborted();
    const uid = documentIdSchema.parse(account.uid);
    const snapshot = await getDocFromServer(doc(team, "members", uid));
    const member = checkedData(() =>
      readIdentity(snapshot, memberSchema, true),
    );
    if (
      snapshot.metadata.hasPendingWrites ||
      member?.status !== "active" ||
      member.role !== account.role
    ) {
      throw new SeasonExportError("access");
    }
    signal.throwIfAborted();
  }

  async function readRounds(
    account: ExportAccount,
    selection: ExportSelection,
    signal: AbortSignal,
  ) {
    const kinds =
      selection.format === "json" || selection.kind === "all"
        ? roundKinds
        : [selection.kind];
    const pages = await Promise.all(
      kinds.map((kind) =>
        readPages(
          query(
            collection(team, "rounds"),
            where("seasonId", "==", selection.seasonId),
            where("recordState", "==", "active"),
            where("kind", "==", kind),
            ...(account.role === "player"
              ? [where("playerId", "==", account.uid)]
              : []),
            orderBy("playedOn", "desc"),
            orderBy(documentId(), "desc"),
          ),
          signal,
        ),
      ),
    );
    const records: DecodedRound[] = [];
    let skippedCount = 0;
    for (const snapshot of pages.flat()) {
      let round;
      try {
        round = firestoreRound(snapshot.id, snapshot.data());
      } catch {
        skippedCount += 1;
        continue;
      }
      if (
        round.recordState !== "active" ||
        round.seasonId !== selection.seasonId ||
        (account.role === "player" && round.playerId !== account.uid)
      ) {
        throw new SeasonExportError("access");
      }
      if (
        selection.format === "json" ||
        selection.length === "all" ||
        round.courseSnapshot.length === selection.length
      ) {
        records.push({ snapshot, round });
      }
    }
    return { records, skippedCount };
  }

  async function effectiveEvents(
    rounds: readonly ActiveRound[],
    signal: AbortSignal,
  ) {
    const events = new Map<
      string,
      ReturnType<typeof firestoreEvent>["status"]
    >();
    const statuses = new Map<
      string,
      ReturnType<typeof firestoreEventRound>["status"]
    >();
    for (const round of rounds) {
      if (round.kind === "practice" || statuses.has(round.eventRoundId))
        continue;
      signal.throwIfAborted();
      let status = events.get(round.eventId);
      if (!status) {
        const event = await getDocFromServer(
          doc(team, "events", round.eventId),
        );
        status = checkedData(() =>
          firestoreEvent(event.id, event.data()),
        ).status;
        events.set(round.eventId, status);
      }
      const setup = await getDocFromServer(
        doc(team, "eventRounds", round.eventRoundId),
      );
      const definition = checkedData(() =>
        firestoreEventRound(setup.id, setup.data()),
      );
      if (
        definition.eventId !== round.eventId ||
        definition.seasonId !== round.seasonId
      ) {
        throw new SeasonExportError("invalid-record");
      }
      statuses.set(
        round.eventRoundId,
        status === "cancelled" ? status : definition.status,
      );
    }
    return statuses;
  }

  async function personalCollections(
    account: ExportAccount,
    seasonId: string,
    records: DecodedRound[],
    signal: AbortSignal,
  ) {
    const sessions = await readPages(
      query(
        collection(team, "drillResults"),
        where("playerId", "==", account.uid),
        where("seasonId", "==", seasonId),
        where("recordState", "==", "active"),
        orderBy("performedOn", "desc"),
        orderBy(documentId(), "desc"),
      ),
      signal,
    );
    return {
      rounds: records.map(({ round }) => ({
        id: round.id,
        data: {
          schemaVersion: round.schemaVersion,
          playedOn: round.playedOn,
          kind: round.kind,
          course: round.courseSnapshot,
          outcome: round.result.outcome,
          strokes: round.result.grossScore,
          scoreSource: round.result.source,
          scorecard:
            round.kind === "practice"
              ? round.detail
              : round.supplemental.status === "invalid"
                ? null
                : round.supplemental.detail,
          scorecardStatus:
            round.kind === "practice" ? "practice" : round.supplemental.status,
        },
      })),
      drillResults: sessions.map((snapshot) => {
        const result = checkedData(() =>
          drillResultRecord(snapshot.id, snapshot.data()),
        );
        if (result.playerId !== account.uid || result.seasonId !== seasonId)
          throw new SeasonExportError("access");
        return {
          id: result.id,
          data: {
            schemaVersion: result.schemaVersion,
            drill: result.drillTitle,
            versionId: result.versionId,
            performedOn: result.performedOn,
            measurement: result.measurementType,
            attempts: result.attempts,
            successes: result.successes,
            strokes: result.strokes,
            notes: result.notes,
          },
        };
      }),
    };
  }

  async function coachCollections(
    season: DocumentSnapshot,
    records: DecodedRound[],
    signal: AbortSignal,
  ) {
    function all(name: string) {
      return readPages(
        query(collection(team, name), orderBy(documentId())),
        signal,
      );
    }
    function inSeason(name: string) {
      return readPages(
        query(
          collection(team, name),
          where("seasonId", "==", season.id),
          orderBy(documentId()),
        ),
        signal,
      );
    }
    const [courses, tees, events, rounds, policies] = await Promise.all([
      all("courses"),
      all("tees"),
      inSeason("events"),
      inSeason("eventRounds"),
      inSeason("rankingPolicies"),
    ]);
    const [drills, versions, assignments, links, results] = await Promise.all([
      all("drills"),
      all("drillVersions"),
      inSeason("assignments"),
      inSeason("assignmentMembers"),
      readPages(
        query(
          collection(team, "drillResults"),
          where("seasonId", "==", season.id),
          where("recordState", "==", "active"),
          orderBy(documentId()),
        ),
        signal,
      ),
    ]);
    const assignmentIds = new Set(assignments.map(({ id }) => id));
    const entries: PortableRecord[] = [];
    const corrections: PortableRecord[] = [];
    for (const row of rounds) {
      signal.throwIfAborted();
      const current = checkedData(() =>
        firestoreEventRound(row.id, row.data()),
      );
      if (current.setupLockedAt === null) continue;
      const snapshot = await getDocFromServer(
        doc(team, "eventRoundEntries", row.id),
      );
      const decoded = checkedData(() => firestoreEventEntries(snapshot.data()));
      if (decoded.confirmedAt !== current.setupLockedAt)
        throw new SeasonExportError("invalid-record");
      entries.push({ id: snapshot.id, data: portableValue(snapshot.data()) });
    }
    for (const { snapshot, round } of records) {
      if (round.kind === "practice" || round.lastCorrectionId === null)
        continue;
      const history = await readPages(
        query(
          collection(snapshot.ref, "corrections"),
          orderBy("resultRevision"),
        ),
        signal,
      );
      const corrected = history.map((entry) =>
        packRecord(entry, (id, raw) => firestoreCorrection(id, round.id, raw)),
      );
      if (corrected.at(-1)?.id !== round.lastCorrectionId)
        throw new SeasonExportError("invalid-record");
      corrections.push(...corrected);
    }
    return {
      seasons: [
        packRecord(season, (_id, raw) => decodeIdentity(raw, seasonSchema)),
      ],
      courses: courses.map((row) => packRecord(row, firestoreCourse)),
      tees: tees.map((row) => packRecord(row, firestoreTee)),
      events: events.map((row) => packRecord(row, firestoreEvent)),
      eventRounds: rounds.map((row) => packRecord(row, firestoreEventRound)),
      eventRoundEntries: entries,
      rounds: records.map(({ snapshot, round }) => {
        if (
          round.kind !== "practice" &&
          round.supplemental.status === "invalid"
        ) {
          throw new SeasonExportError("invalid-record");
        }
        return { id: snapshot.id, data: portableValue(snapshot.data()) };
      }),
      corrections,
      rankingPolicies: policies.map((row) =>
        packRecord(row, (_id, raw) =>
          rankingPolicySchema.parse(timestampFields(raw, ["createdAt"])),
        ),
      ),
      drills: drills.map((row) =>
        packRecord(row, (_id, raw) =>
          drillSchema.parse(timestampFields(raw, auditTimes)),
        ),
      ),
      drillVersions: versions.map((row) =>
        packRecord(row, (_id, raw) =>
          drillVersionSchema.parse(timestampFields(raw, ["createdAt"])),
        ),
      ),
      assignments: assignments.map((row) => packRecord(row, decodeAssignment)),
      assignmentMembers: links
        .filter((row) => assignmentIds.has(String(row.get("assignmentId"))))
        .map((row) => packRecord(row, decodeMember)),
      drillResults: results.map((row) => packRecord(row, drillResultRecord)),
    };
  }

  return {
    async seasons(account, signal) {
      await requireMembership(account, signal);
      const current = await getDocFromServer(team);
      const provisioned = checkedData(() => readIdentity(current, teamSchema));
      const options = await readPages(
        query(seasons, orderBy("startsOn", "desc")),
        signal,
      );
      return options
        .map((snapshot) => {
          const season = checkedData(() =>
            decodeIdentity(snapshot.data(), seasonSchema),
          );
          return { id: snapshot.id, name: season.name };
        })
        .sort(
          (first, second) =>
            Number(second.id === provisioned?.activeSeasonId) -
            Number(first.id === provisioned?.activeSeasonId),
        );
    },
    async prepare(account, selection, signal) {
      await requireMembership(account, signal);
      const season = await getDocFromServer(
        doc(seasons, documentIdSchema.parse(selection.seasonId)),
      );
      if (!season.exists()) throw new SeasonExportError("invalid-record");
      checkedData(() => decodeIdentity(season.data(), seasonSchema));
      const { records, skippedCount } = await readRounds(
        account,
        selection,
        signal,
      );
      const fileStem = `redhawks-${selection.seasonId}-${account.role === "coach" ? "team" : "my"}`;
      if (selection.format === "csv") {
        const rounds = records.map(({ round }) => round);
        const content = roundsCsv(
          rounds,
          await effectiveEvents(rounds, signal),
          account.role === "coach",
        );
        await requireMembership(account, signal);
        return {
          fileName: `${fileStem}-rounds.csv`,
          mimeType: "text/csv;charset=utf-8",
          content,
          recordCount: rounds.length,
          skippedCount,
        };
      }
      if (skippedCount > 0) throw new SeasonExportError("invalid-record");
      const collections =
        account.role === "coach"
          ? await coachCollections(season, records, signal)
          : await personalCollections(account, season.id, records, signal);
      const counts = Object.fromEntries(
        Object.entries(collections).map(([key, items]) => [key, items.length]),
      );
      const payload = {
        exportVersion: 1,
        audience: account.role,
        sourceProjectLabel: db.app.options.projectId ?? "Redhawks Golf",
        generatedAt: new Date().toISOString(),
        teamId,
        seasonId: season.id,
        schemaVersions: Object.fromEntries(
          Object.keys(collections).map((key) => [key, 1]),
        ),
        counts,
        collections,
      };
      const encoded = new TextEncoder().encode(JSON.stringify(payload));
      const checksum = Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", encoded)),
        (byte) => byte.toString(16).padStart(2, "0"),
      ).join("");
      await requireMembership(account, signal);
      return {
        fileName: `${fileStem}-season.json`,
        mimeType: "application/json",
        content: JSON.stringify({ ...payload, checksum }, null, 2) + "\n",
        recordCount: Object.values(counts).reduce(
          (total, count) => total + count,
          0,
        ),
        skippedCount: 0,
      };
    },
  };
}
