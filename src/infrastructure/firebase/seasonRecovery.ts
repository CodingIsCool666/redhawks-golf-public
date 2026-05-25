import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  doc,
  getDocFromServer,
  runTransaction,
  Timestamp,
} from "firebase/firestore";
import type { Firestore } from "firebase/firestore";
import { z } from "zod";
import { drillSchema, drillVersionSchema } from "../../domain/golf/drill";
import { assignmentMemberId } from "../../domain/golf/drillAssignment";
import {
  drillResultIdSchema,
  drillResultSchema,
} from "../../domain/golf/drillResult";
import { rankingPolicySchema } from "../../domain/golf/ranking";
import {
  documentIdSchema,
  instantSchema,
  officialRoundIdSchema,
} from "../../domain/golf/values";
import { seasonSchema, teamSchema } from "../../domain/identity/schemas";
import { decodeAssignment, decodeMember } from "./drillAssignments";
import {
  firestoreCorrection,
  firestoreCourse,
  firestoreEvent,
  firestoreEventEntries,
  firestoreEventRound,
  firestoreRound,
  firestoreTee,
} from "./golfConverters";
import { decodeIdentity, readIdentity } from "./identityConverters";
import { timestampFields } from "./timestamps";

const collections = z.enum([
  "seasons",
  "courses",
  "tees",
  "events",
  "eventRounds",
  "eventRoundEntries",
  "rounds",
  "corrections",
  "rankingPolicies",
  "drills",
  "drillVersions",
  "assignments",
  "assignmentMembers",
  "drillResults",
]);
type Collection = z.infer<typeof collections>;
type RawRecord = Record<string, unknown>;
const rawRecord = z.record(z.string(), z.unknown());
const exportDocument = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,400}$/),
  data: rawRecord,
});
const packageSchema = z.strictObject({
  exportVersion: z.literal(1),
  audience: z.literal("coach"),
  sourceProjectLabel: z.string().regex(/^demo-redhawks-[a-z0-9-]+$/),
  generatedAt: z.iso.datetime(),
  teamId: documentIdSchema,
  seasonId: documentIdSchema,
  schemaVersions: z.record(collections, z.literal(1)),
  counts: z.record(collections, z.int().nonnegative()),
  collections: z.record(collections, z.array(exportDocument)),
  checksum: z.string().regex(/^[a-f0-9]{64}$/),
});

type RecoveryRecord = { path: string; group: Collection; data: RawRecord };
type Release = {
  schemaVersion: 1;
  releaseNumber: number;
  releasedAt: Timestamp;
};
export type SeasonRecovery = {
  teamId: string;
  seasonId: string;
  active: boolean;
  counts: z.infer<typeof packageSchema>["counts"];
  checksum: string;
  records: RecoveryRecord[];
  release: Release | null;
};

const timestamp = z.iso.datetime({ precision: 9 });
const audits = ["createdAt", "updatedAt"] as const;
const auditByGroup: Record<Collection, readonly string[]> = {
  seasons: audits,
  courses: audits,
  tees: audits,
  events: audits,
  eventRounds: [...audits, "setupLockedAt"],
  eventRoundEntries: [...audits, "confirmedAt"],
  rounds: [...audits, "resultUpdatedAt", "detailUpdatedAt"],
  corrections: [...audits, "correctedAt"],
  rankingPolicies: ["createdAt"],
  drills: audits,
  drillVersions: ["createdAt"],
  assignments: audits,
  assignmentMembers: ["assignedAt"],
  drillResults: audits,
};

function requireValue(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function assertSafeKeys(value: unknown) {
  if (Array.isArray(value)) {
    value.forEach(assertSafeKeys);
  } else if (value !== null && typeof value === "object") {
    requireValue(
      !Object.hasOwn(value, "__proto__"),
      "The package contains an unsupported field name.",
    );
    Object.values(value).forEach(assertSafeKeys);
  }
}

function reviveTimes(record: RawRecord, fields: readonly string[]) {
  const data = { ...record };
  for (const field of fields) {
    if (!Object.hasOwn(data, field) || data[field] === null) continue;
    const text = timestamp.parse(data[field]);
    const base = text.slice(0, -10) + "000Z";
    const milliseconds = Date.parse(base);
    requireValue(
      new Date(milliseconds).toISOString() === base,
      "Invalid UTC timestamp.",
    );
    data[field] = new Timestamp(
      milliseconds / 1_000,
      Number(text.slice(-10, -1)),
    );
  }
  return data;
}

function reviveDocument(group: Collection, row: RawRecord) {
  const data = reviveTimes(row, auditByGroup[group]);
  if (group === "rounds") {
    data.result = reviveTimes(rawRecord.parse(data.result), ["confirmedAt"]);
  }
  if (group === "corrections") {
    data.oldResult = reviveTimes(rawRecord.parse(data.oldResult), [
      "confirmedAt",
    ]);
    data.newResult = reviveTimes(rawRecord.parse(data.newResult), [
      "confirmedAt",
    ]);
  }
  if (group === "assignments") {
    data.protocol = reviveTimes(rawRecord.parse(data.protocol), ["createdAt"]);
  }
  return data;
}

export function inspectSeasonPackage(input: unknown): SeasonRecovery {
  assertSafeKeys(input);
  const raw = rawRecord.safeParse(input);
  requireValue(
    raw.success,
    "Use a version-one synthetic coach season package.",
  );
  const parsed = packageSchema.safeParse(raw.data);
  requireValue(
    parsed.success,
    "Use a version-one synthetic coach season package.",
  );
  const { checksum, ...payload } = raw.data;
  requireValue(
    createHash("sha256").update(JSON.stringify(payload)).digest("hex") ===
      checksum,
    "The season package checksum does not match.",
  );

  const bundle = parsed.data;
  const records: RecoveryRecord[] = [];
  const paths = new Set<string>();
  function load<T>(
    group: Collection,
    decode: (id: string, data: RawRecord) => T,
  ) {
    const rows = bundle.collections[group];
    requireValue(
      rows.length === bundle.counts[group],
      `The ${group} count does not match.`,
    );
    return rows.map(({ id, data }) => {
      let raw: RawRecord;
      let value: T;
      try {
        raw = reviveDocument(group, data);
        value = decode(id, raw);
      } catch {
        throw new Error(`A record in ${group} does not match its schema.`);
      }
      const parent =
        group === "corrections"
          ? `rounds/${officialRoundIdSchema.parse(raw.roundId)}/corrections`
          : group;
      const path = `teams/${bundle.teamId}/${parent}/${id}`;
      requireValue(
        !paths.has(path),
        `The ${group} collection contains a duplicate record.`,
      );
      paths.add(path);
      records.push({ path, group, data: raw });
      return [id, value] as const;
    });
  }

  const seasons = new Map(
    load("seasons", (_id, data) => decodeIdentity(data, seasonSchema)),
  );
  const season = seasons.get(bundle.seasonId);
  requireValue(
    seasons.size === 1 && season,
    "The package must contain its selected season.",
  );
  const scoped = (seasonId: string) => seasonId === bundle.seasonId;
  const dated = (date: string) =>
    date >= season.startsOn && date <= season.endsOn;

  const courses = new Map(load("courses", firestoreCourse));
  for (const [, tee] of load("tees", firestoreTee)) {
    requireValue(
      courses.has(tee.courseId),
      "A tee refers to a missing course.",
    );
  }

  const events = new Map(load("events", firestoreEvent));
  requireValue(
    [...events.values()].every((event) => scoped(event.seasonId)),
    "An event belongs to another season.",
  );
  const eventRounds = new Map(load("eventRounds", firestoreEventRound));
  const entrants = new Map(
    load("eventRoundEntries", (_id, data) => firestoreEventEntries(data)),
  );
  for (const [id, round] of eventRounds) {
    requireValue(
      events.has(round.eventId) &&
        scoped(round.seasonId) &&
        dated(round.playedOn),
      "An event round refers to a missing event or lies outside the season.",
    );
    requireValue(
      (entrants.get(id)?.confirmedAt ?? null) === round.setupLockedAt,
      "An event round has an inconsistent entrant lock.",
    );
  }
  requireValue(
    [...entrants.keys()].every((id) => eventRounds.has(id)),
    "An entrant list has no event round.",
  );

  const rounds = new Map(load("rounds", firestoreRound));
  const corrections = load("corrections", (id, data) =>
    firestoreCorrection(id, officialRoundIdSchema.parse(data.roundId), data),
  );
  const correctionHistory = new Map<string, typeof corrections>();
  for (const entry of corrections) {
    const roundId = entry[1].roundId;
    const history = correctionHistory.get(roundId) ?? [];
    history.push(entry);
    correctionHistory.set(roundId, history);
  }
  for (const [id, round] of rounds) {
    requireValue(
      round.recordState === "active" &&
        scoped(round.seasonId) &&
        dated(round.playedOn),
      "A score record is outside the selected season.",
    );
    if (round.kind === "practice") continue;
    const event = events.get(round.eventId);
    const setup = eventRounds.get(round.eventRoundId);
    requireValue(
      event?.type === round.kind &&
        setup?.eventId === round.eventId &&
        setup.sequence === round.eventSequence &&
        entrants
          .get(round.eventRoundId)
          ?.expectedPlayerIds.includes(round.playerId),
      "An official slot has no matching locked setup.",
    );
    requireValue(
      round.supplemental.status !== "invalid",
      "An official scorecard needs review.",
    );
    const history = (correctionHistory.get(id) ?? []).sort(
      ([, a], [, b]) => a.resultRevision - b.resultRevision,
    );
    const last = history.at(-1);
    requireValue(
      history.length === Math.max(0, round.resultRevision - 1) &&
        (last?.[0] ?? null) === round.lastCorrectionId,
      "The official correction history is incomplete.",
    );
    for (const [index, [, audit]] of history.entries()) {
      const previous = history[index - 1]?.[1];
      requireValue(
        audit.resultRevision === index + 2 &&
          dated(audit.oldPlayedOn) &&
          dated(audit.newPlayedOn) &&
          (!previous ||
            (isDeepStrictEqual(previous.newResult, audit.oldResult) &&
              previous.newPlayedOn === audit.oldPlayedOn)),
        "The official correction history has inconsistent revisions.",
      );
    }
    requireValue(
      !last ||
        (isDeepStrictEqual(last[1].newResult, round.result) &&
          last[1].newPlayedOn === round.playedOn),
      "The latest correction differs from the official result.",
    );
    correctionHistory.delete(id);
  }
  requireValue(
    correctionHistory.size === 0,
    "A correction has no official result.",
  );
  for (const [, policy] of load("rankingPolicies", (_id, data) =>
    rankingPolicySchema.parse(timestampFields(data, ["createdAt"])),
  )) {
    requireValue(
      scoped(policy.seasonId),
      "A ranking policy belongs to another season.",
    );
  }

  const drills = new Map(
    load("drills", (_id, data) =>
      drillSchema.parse(timestampFields(data, audits)),
    ),
  );
  const versions = new Map(
    load("drillVersions", (_id, data) =>
      drillVersionSchema.parse(timestampFields(data, ["createdAt"])),
    ),
  );
  for (const [id, drill] of drills) {
    requireValue(
      versions.get(drill.currentVersionId)?.drillId === id,
      "A drill lacks its saved current version.",
    );
  }
  requireValue(
    [...versions.values()].every((version) => drills.has(version.drillId)),
    "A drill version lacks its drill.",
  );
  const assignments = new Map(load("assignments", decodeAssignment));
  const releaseNumbers = new Set<number>();
  for (const assignment of assignments.values()) {
    requireValue(
      scoped(assignment.seasonId) &&
        dated(assignment.startsOn) &&
        (!assignment.dueOn || dated(assignment.dueOn)) &&
        isDeepStrictEqual(
          versions.get(assignment.versionId),
          assignment.protocol,
        ) &&
        !releaseNumbers.has(assignment.releaseNumber),
      "An assignment has an inconsistent protocol or release.",
    );
    releaseNumbers.add(assignment.releaseNumber);
  }
  const links = new Map(load("assignmentMembers", decodeMember));
  for (const link of links.values()) {
    const assignment = assignments.get(link.assignmentId);
    requireValue(
      assignment?.seasonId === link.seasonId &&
        assignment?.versionId === link.versionId &&
        assignment?.releaseNumber === link.releaseNumber,
      "An assignment link lacks its matching published assignment.",
    );
  }
  for (const [, session] of load("drillResults", (id, data) => {
    drillResultIdSchema.parse(id);
    return drillResultSchema.parse(timestampFields(data, audits));
  })) {
    const protocol = versions.get(session.versionId);
    const link = session.assignmentId
      ? links.get(assignmentMemberId(session.assignmentId, session.playerId))
      : null;
    requireValue(
      scoped(session.seasonId) &&
        dated(session.performedOn) &&
        protocol?.drillId === session.drillId &&
        protocol.title === session.drillTitle &&
        protocol.measurementType === session.measurementType &&
        (protocol.measurementType !== "successCount" ||
          protocol.attemptsRequired === session.attempts) &&
        (!session.assignmentId || link?.versionId === session.versionId),
      "A drill session lacks its saved protocol or assignment link.",
    );
  }
  const lastRelease = [...assignments.values()].sort(
    (a, b) => b.releaseNumber - a.releaseNumber,
  )[0];
  const assignmentPath = `teams/${bundle.teamId}/assignments/${lastRelease?.id}`;
  const releasedAt = records.find(({ path }) => path === assignmentPath)?.data
    .createdAt;
  requireValue(
    !lastRelease || releasedAt instanceof Timestamp,
    "The last assignment release has an invalid timestamp.",
  );
  return {
    teamId: bundle.teamId,
    seasonId: bundle.seasonId,
    active: season.status === "active",
    counts: bundle.counts,
    checksum: bundle.checksum,
    records,
    release:
      lastRelease && releasedAt instanceof Timestamp
        ? {
            schemaVersion: 1,
            releaseNumber: lastRelease.releaseNumber,
            releasedAt,
          }
        : null,
  };
}

const releaseSchema = z.strictObject({
  schemaVersion: z.literal(1),
  releaseNumber: z.int().positive(),
  releasedAt: instantSchema,
});

export async function applySeasonRecovery(
  db: Firestore,
  recovery: SeasonRecovery,
) {
  requireValue(
    db.app.options.projectId === "demo-redhawks-restore",
    "Select the dedicated recovery emulator project.",
  );
  const teamRef = doc(db, "teams", recovery.teamId);
  const team = readIdentity(await getDocFromServer(teamRef), teamSchema);
  requireValue(
    team,
    "Provision the synthetic destination team before applying recovery.",
  );
  requireValue(
    !recovery.active || team.activeSeasonId === recovery.seasonId,
    "Set the synthetic team’s active season to match the package before using it.",
  );

  const expected = recovery.records.map((record) => ({
    ...record,
    ref: doc(db, record.path),
  }));
  for (const item of expected) {
    const existing = await getDocFromServer(item.ref);
    requireValue(
      !existing.exists() || isDeepStrictEqual(existing.data(), item.data),
      `An existing ${item.group} record differs. Recovery stopped.`,
    );
  }
  const batchSize = 25;
  let restored = 0;
  for (let start = 0; start < expected.length; start += batchSize) {
    const batch = expected.slice(start, start + batchSize);
    restored += await runTransaction(db, async (transaction) => {
      const current = await Promise.all(
        batch.map((item) => transaction.get(item.ref)),
      );
      let written = 0;
      for (const [index, item] of batch.entries()) {
        const record = current[index];
        requireValue(
          record,
          "The emulator did not return the requested record.",
        );
        if (record.exists()) {
          requireValue(
            isDeepStrictEqual(record.data(), item.data),
            `An existing ${item.group} record differs. Recovery stopped.`,
          );
        } else {
          transaction.set(item.ref, item.data);
          written += 1;
        }
      }
      return written;
    });
  }
  const release = recovery.release;
  if (release) {
    await runTransaction(db, async (transaction) => {
      const ref = doc(teamRef, "practiceAssignmentState", "release");
      const current = await transaction.get(ref);
      const prior = current.exists()
        ? releaseSchema.parse(timestampFields(current.data(), ["releasedAt"]))
        : null;
      if (release.releaseNumber > (prior?.releaseNumber ?? 0))
        transaction.set(ref, release);
    });
  }
  for (const item of expected) {
    const actual = await getDocFromServer(item.ref);
    requireValue(
      actual.exists() && isDeepStrictEqual(actual.data(), item.data),
      `Verification failed for ${item.group}.`,
    );
  }
  return { restored, verified: expected.length, checksum: recovery.checksum };
}
