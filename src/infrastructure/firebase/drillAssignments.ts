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
  startAfter,
  where,
} from "firebase/firestore";
import type {
  DocumentSnapshot,
  Firestore,
  Query,
  Transaction,
} from "firebase/firestore";
import { z, ZodError } from "zod";
import type { DrillAssignments } from "../../application/golf/assignments";
import { GolfRepositoryError } from "../../application/golf/repositories";
import { drillSchema, drillVersionSchema } from "../../domain/golf/drill";
import {
  assignmentBatchSize,
  assignmentIdSchema,
  assignmentMemberId,
  assignmentMemberSchema,
  assignmentPreparationSchema,
  assignmentRecipientsSchema,
  assignmentTermsSchema,
  drillAssignmentSchema,
  matchesAssignmentProtocol,
  maxAssignmentRecipients,
} from "../../domain/golf/drillAssignment";
import type { AssignmentTerms } from "../../domain/golf/drillAssignment";
import {
  documentIdSchema,
  instantSchema,
  sameGolfPayload,
} from "../../domain/golf/values";
import {
  memberSchema,
  seasonSchema,
  teamSchema,
} from "../../domain/identity/schemas";
import { readIdentity } from "./identityConverters";
import { timestampFields } from "./timestamps";

const auditFields = ["createdAt", "updatedAt"] as const;
const pageSize = 25;
const releaseNumberSchema = z.int().positive();
const releaseSchema = z.strictObject({
  schemaVersion: z.literal(1),
  releaseNumber: releaseNumberSchema,
  releasedAt: instantSchema,
});

function changed(
  message = "This assignment changed. Reload it before trying again.",
) {
  return new GolfRepositoryError("conflict", message);
}

export function decodeAssignment(id: string, raw: unknown) {
  const data = timestampFields(raw, auditFields);
  return {
    ...drillAssignmentSchema.parse({
      ...data,
      protocol: timestampFields(data?.protocol, ["createdAt"]),
    }),
    id: assignmentIdSchema.parse(id),
  };
}

export function decodeMember(id: string, raw: unknown) {
  const data = assignmentMemberSchema.parse(
    timestampFields(raw, ["assignedAt"]),
  );
  if (id !== assignmentMemberId(data.assignmentId, data.playerId))
    throw new GolfRepositoryError(
      "invalid-record",
      "The assignment member link is invalid.",
    );
  return data;
}

function preparationData(snapshot: DocumentSnapshot) {
  return snapshot.exists()
    ? assignmentPreparationSchema.parse(
        timestampFields(snapshot.data(), [...auditFields, "teamUpdatedAt"]),
      )
    : null;
}

function publishedThrough(snapshot: DocumentSnapshot) {
  return snapshot.exists()
    ? releaseSchema.parse(timestampFields(snapshot.data(), ["releasedAt"]))
        .releaseNumber
    : 0;
}

async function acknowledgedPage<T>(
  source: Query,
  decode: (id: string, raw: unknown) => T,
) {
  const page = await getDocsFromServer(source);
  if (page.metadata.hasPendingWrites) throw changed();
  const records: T[] = [];
  let invalidCount = 0;
  for (const doc of page.docs) {
    try {
      records.push(decode(doc.id, doc.data()));
    } catch (error) {
      if (!(error instanceof ZodError || error instanceof GolfRepositoryError))
        throw error;
      invalidCount += 1;
    }
  }
  return { records, invalidCount, page };
}

async function assignmentPage<T>(
  source: Query,
  after: number | null,
  decode: (id: string, raw: unknown) => T,
) {
  const ordered = query(
    source,
    orderBy("releaseNumber", "desc"),
    limit(pageSize),
  );
  const { records, invalidCount, page } = await acknowledgedPage(
    after === null
      ? ordered
      : query(ordered, startAfter(releaseNumberSchema.parse(after))),
    decode,
  );
  const cursor = releaseNumberSchema.safeParse(
    page.docs.at(-1)?.get("releaseNumber"),
  );
  return {
    records,
    invalidCount,
    nextCursor: page.size === pageSize && cursor.success ? cursor.data : null,
  };
}

export function createDrillAssignments(
  db: Firestore,
  teamId: string,
): DrillAssignments {
  const team = doc(db, "teams", documentIdSchema.parse(teamId));
  const assignments = collection(team, "assignments");
  const members = collection(team, "assignmentMembers");
  const preparation = doc(team, "practiceAssignmentState", "preparation");
  const release = doc(team, "practiceAssignmentState", "release");
  const assignmentRef = (id: string) =>
    doc(assignments, assignmentIdSchema.parse(id));
  const linkRef = (id: string, playerId: string) =>
    doc(members, assignmentMemberId(id, playerId));

  async function getAssignment(id: string) {
    const snapshot = await getDocFromServer(assignmentRef(id));
    if (snapshot.metadata.hasPendingWrites) throw changed();
    return snapshot.exists() ? decodeAssignment(id, snapshot.data()) : null;
  }

  async function listMembers(id: string) {
    const { records, invalidCount } = await acknowledgedPage(
      query(
        members,
        where("assignmentId", "==", assignmentIdSchema.parse(id)),
        limit(maxAssignmentRecipients),
      ),
      decodeMember,
    );
    return { records, invalidCount };
  }

  async function currentSource(
    transaction: Transaction,
    terms: AssignmentTerms,
  ) {
    const [teamDoc, seasonDoc, drillDoc, versionDoc] = await Promise.all([
      transaction.get(team),
      transaction.get(doc(team, "seasons", terms.seasonId)),
      transaction.get(doc(team, "drills", terms.drillId)),
      transaction.get(doc(team, "drillVersions", terms.versionId)),
    ]);
    const config = readIdentity(teamDoc, teamSchema);
    const season = readIdentity(seasonDoc, seasonSchema);
    const teamUpdatedAt: unknown = teamDoc.get("updatedAt");
    if (
      config?.activeSeasonId !== terms.seasonId ||
      season?.status !== "active" ||
      !(teamUpdatedAt instanceof Timestamp)
    ) {
      throw changed("The active season changed. Review the assignment setup.");
    }
    if (
      terms.startsOn < season.startsOn ||
      terms.startsOn > season.endsOn ||
      (terms.dueOn !== null && terms.dueOn > season.endsOn)
    ) {
      throw new GolfRepositoryError(
        "ineligible",
        "Choose dates within the active season.",
      );
    }
    const drill = drillDoc.exists()
      ? drillSchema.parse(timestampFields(drillDoc.data(), auditFields))
      : null;
    const rawProtocol = versionDoc.data();
    if (
      !drill?.active ||
      drill.currentVersionId !== terms.versionId ||
      !rawProtocol ||
      drill.title !== terms.title
    ) {
      throw changed(
        "The drill changed. Review its current version before assigning it.",
      );
    }
    const protocol = drillVersionSchema.parse(
      timestampFields(rawProtocol, ["createdAt"]),
    );
    if (
      drill.category !== protocol.category ||
      !matchesAssignmentProtocol(terms, protocol)
    ) {
      throw new GolfRepositoryError(
        "ineligible",
        "The target and drill protocol must use the same scoring method.",
      );
    }
    return { rawProtocol, teamUpdatedAt };
  }

  return {
    getAssignment,
    async getPlayerLink(id, uid) {
      const ref = linkRef(id, uid);
      const snapshot = await getDocFromServer(ref);
      if (snapshot.metadata.hasPendingWrites) throw changed();
      return snapshot.exists() ? decodeMember(ref.id, snapshot.data()) : null;
    },
    listAssignments: (seasonId, after) =>
      assignmentPage(
        query(
          assignments,
          where("seasonId", "==", documentIdSchema.parse(seasonId)),
        ),
        after,
        decodeAssignment,
      ),
    listMembers,
    async listPlayerLinks(uid, seasonId, after) {
      const state = await getDocFromServer(release);
      if (state.metadata.hasPendingWrites) throw changed();
      return assignmentPage(
        query(
          members,
          where("playerId", "==", documentIdSchema.parse(uid)),
          where("seasonId", "==", documentIdSchema.parse(seasonId)),
          where("releaseNumber", "<=", publishedThrough(state)),
        ),
        after,
        decodeMember,
      );
    },
    async getPreparation() {
      const snapshot = await getDocFromServer(preparation);
      if (snapshot.metadata.hasPendingWrites) throw changed();
      return preparationData(snapshot);
    },
    async beginPreparation({ uid, id, terms, playerIds }) {
      const input = assignmentTermsSchema.parse(terms);
      const selected = assignmentRecipientsSchema.parse(playerIds).sort();
      const ref = assignmentRef(id);
      documentIdSchema.parse(uid);
      const published = await runTransaction(db, async (transaction) => {
        const [draft, prior] = await Promise.all([
          transaction.get(preparation),
          transaction.get(ref),
        ]);
        if (prior.exists()) {
          const saved = decodeAssignment(id, prior.data());
          if (sameGolfPayload(saved, { ...saved, ...input })) return true;
          throw changed();
        }
        const current = preparationData(draft);
        if (current) {
          if (
            current.assignmentId === id &&
            sameGolfPayload(current.terms, input) &&
            sameGolfPayload(current.playerIds, selected)
          )
            return false;
          throw changed(
            "An assignment is already being prepared. Open Assignments to finish or discard it.",
          );
        }
        const [sources, state] = await Promise.all([
          currentSource(transaction, input),
          transaction.get(release),
        ]);
        transaction.set(preparation, {
          schemaVersion: 1,
          assignmentId: id,
          releaseNumber: publishedThrough(state) + 1,
          terms: input,
          playerIds: selected,
          cursor: 0,
          status: "preparing",
          teamUpdatedAt: sources.teamUpdatedAt,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return false;
      });
      if (published) {
        const { records, invalidCount } = await listMembers(id);
        if (
          invalidCount > 0 ||
          !sameGolfPayload(
            records.map((member) => member.playerId).sort(),
            selected,
          )
        )
          throw changed(
            "This assignment was published with a different roster.",
          );
      }
    },
    async advancePreparation(uid, id) {
      documentIdSchema.parse(uid);
      const ref = assignmentRef(id);
      const progress = await runTransaction(db, async (transaction) => {
        const [draft, prior] = await Promise.all([
          transaction.get(preparation),
          transaction.get(ref),
        ]);
        if (prior.exists()) return null;
        const current = preparationData(draft);
        if (current?.assignmentId !== id || current.status !== "preparing")
          throw changed("This preparation is no longer available to publish.");
        const { terms, playerIds, cursor, releaseNumber } = current;
        if (cursor === playerIds.length) {
          const source = await currentSource(transaction, terms);
          const reviewed: unknown = draft.get("teamUpdatedAt");
          if (
            !(reviewed instanceof Timestamp) ||
            !reviewed.isEqual(source.teamUpdatedAt)
          )
            throw changed(
              "Team access or settings changed. Discard this preparation and review the roster again.",
            );
          transaction.set(ref, {
            ...terms,
            protocol: source.rawProtocol,
            status: "active",
            releaseNumber,
            schemaVersion: 1,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            createdBy: uid,
          });
          transaction.set(release, {
            schemaVersion: 1,
            releaseNumber,
            releasedAt: serverTimestamp(),
          });
          transaction.delete(preparation);
          return null;
        }
        const batch = playerIds.slice(cursor, cursor + assignmentBatchSize);
        const snapshots = await Promise.all(
          batch.map((playerId) =>
            transaction.get(doc(team, "members", playerId)),
          ),
        );
        if (
          snapshots.some((snapshot) => {
            const member = readIdentity(snapshot, memberSchema, true);
            return member?.status !== "active" || member.role !== "player";
          })
        )
          throw changed(
            "A selected player no longer has team access. Discard this preparation and review the roster.",
          );
        for (const playerId of batch) {
          transaction.set(linkRef(id, playerId), {
            schemaVersion: 1,
            assignmentId: id,
            playerId,
            seasonId: terms.seasonId,
            versionId: terms.versionId,
            releaseNumber,
            assignedAt: serverTimestamp(),
            status: "active",
          });
        }
        const ready = cursor + batch.length;
        transaction.update(preparation, {
          cursor: ready,
          updatedAt: serverTimestamp(),
        });
        return { status: "preparing" as const, ready, total: playerIds.length };
      });
      if (progress) return progress;
      const saved = await getAssignment(id);
      if (!saved)
        throw changed("The assignment publication couldn’t be confirmed.");
      return { status: "published", assignment: saved };
    },
    async discardPreparation(id) {
      const ref = assignmentRef(id);
      // Beginning discard, removing bounded batches, then removing the empty preparation.
      const maxSteps =
        Math.ceil(maxAssignmentRecipients / assignmentBatchSize) + 2;
      for (let index = 0; index < maxSteps; index += 1) {
        const discarded = await runTransaction(db, async (transaction) => {
          const [draft, published] = await Promise.all([
            transaction.get(preparation),
            transaction.get(ref),
          ]);
          if (published.exists())
            throw changed(
              "This assignment was already published. You can cancel it from its details.",
            );
          const current = preparationData(draft);
          if (current?.assignmentId !== id) return true;
          if (current.status === "preparing") {
            transaction.update(preparation, {
              status: "discarding",
              updatedAt: serverTimestamp(),
            });
          } else if (current.cursor === 0) {
            transaction.delete(preparation);
            return true;
          } else {
            const next = Math.max(0, current.cursor - assignmentBatchSize);
            for (const playerId of current.playerIds.slice(
              next,
              current.cursor,
            ))
              transaction.delete(linkRef(id, playerId));
            transaction.update(preparation, {
              cursor: next,
              updatedAt: serverTimestamp(),
            });
          }
          return false;
        });
        if (discarded) return;
      }
      throw changed(
        "The preparation still needs to be discarded. Try again from Assignments.",
      );
    },
    async setAssignmentStatus(id, status) {
      const ref = assignmentRef(id);
      await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(ref);
        if (!snapshot.exists()) throw changed();
        const record = decodeAssignment(id, snapshot.data());
        if (record.status === status) return;
        if (record.status !== "active") throw changed();
        transaction.update(ref, { status, updatedAt: serverTimestamp() });
      });
    },
    async cancelMember(id, playerId) {
      const ref = linkRef(id, playerId);
      await runTransaction(db, async (transaction) => {
        const [assignment, snapshot] = await Promise.all([
          transaction.get(assignmentRef(id)),
          transaction.get(ref),
        ]);
        if (!assignment.exists() || !snapshot.exists()) throw changed();
        const member = decodeMember(ref.id, snapshot.data());
        if (member.status === "cancelled") return;
        const saved = decodeAssignment(id, assignment.data());
        if (
          saved.status !== "active" ||
          saved.releaseNumber !== member.releaseNumber
        )
          throw changed();
        transaction.update(ref, { status: "cancelled" });
      });
    },
  };
}
