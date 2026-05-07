import {
  collection,
  doc,
  documentId,
  getDocFromServer,
  getDocsFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  startAfter,
} from "firebase/firestore";
import type { Firestore } from "firebase/firestore";
import type { z } from "zod";
import { demoTeamId } from "../../application/identity/repository";
import { unpublishedRankingState } from "../../domain/golf/rankingPublication";
import type {
  IdentityRead,
  IdentityRepository,
} from "../../application/identity/repository";
import {
  displayNameSchema,
  joinRequestSchema,
  memberSchema,
  rosterSchema,
  seasonSchema,
  teamSchema,
} from "../../domain/identity/schemas";
import { decodeIdentity, readIdentity } from "./identityConverters";

const pageSize = 25;

class IdentityConflict extends Error {
  constructor() {
    super("Team access changed. Refresh and try again.");
    this.name = "IdentityConflict";
  }
}

export function createIdentityRepository(db: Firestore): IdentityRepository {
  const teamRef = doc(db, "teams", demoTeamId);
  const recordRef = (collectionName: string, uid: string) =>
    doc(teamRef, collectionName, uid);

  function watch<T>(
    collectionName: string,
    uid: string,
    schema: z.ZodType<T>,
    receive: (result: IdentityRead<T>) => void,
  ) {
    let confirmed = false;
    return onSnapshot(
      recordRef(collectionName, uid),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (snapshot.metadata.hasPendingWrites) return;
        if (snapshot.metadata.fromCache) {
          if (confirmed) receive({ status: "unavailable" });
          return;
        }
        confirmed = true;
        try {
          receive({
            status: "ready",
            value: readIdentity(snapshot, schema, true),
          });
        } catch {
          receive({ status: "unavailable" });
        }
      },
      () => receive({ status: "unavailable" }),
    );
  }

  async function listPage<T>(
    collectionName: string,
    cursor: string | null,
    schema: z.ZodType<T>,
  ) {
    const base = query(
      collection(teamRef, collectionName),
      orderBy(documentId()),
      limit(pageSize),
    );
    const page = await getDocsFromServer(
      cursor === null ? base : query(base, startAfter(cursor)),
    );
    return {
      entries: page.docs.map((snapshot) =>
        decodeIdentity(snapshot.data(), schema, snapshot.id),
      ),
      nextCursor:
        page.size === pageSize ? (page.docs.at(-1)?.id ?? null) : null,
    };
  }

  return {
    watchMember: (uid, receive) => watch("members", uid, memberSchema, receive),
    watchRequest: (uid, receive) =>
      watch("joinRequests", uid, joinRequestSchema, receive),
    getTeamContext() {
      return runTransaction(db, async (transaction) => {
        const team = readIdentity(await transaction.get(teamRef), teamSchema);
        if (!team) throw new IdentityConflict();
        const season = team.activeSeasonId
          ? readIdentity(
              await transaction.get(recordRef("seasons", team.activeSeasonId)),
              seasonSchema,
            )
          : null;
        if (team.activeSeasonId && season?.status !== "active")
          throw new IdentityConflict();
        return { team, season };
      });
    },
    listRequests: (cursor) =>
      listPage("joinRequests", cursor, joinRequestSchema),
    listRoster: (cursor) => listPage("roster", cursor, rosterSchema),
    async getRosterEntry(uid) {
      return readIdentity(
        await getDocFromServer(recordRef("roster", uid)),
        rosterSchema,
        true,
      );
    },
    async submitRequest(uid, name) {
      const displayName = displayNameSchema.parse(name.trim());
      const ref = recordRef("joinRequests", uid);
      await runTransaction(db, async (transaction) => {
        const existing = readIdentity(
          await transaction.get(ref),
          joinRequestSchema,
          true,
        );
        const requested = {
          displayName,
          status: "pending",
          decidedBy: null,
          decidedAt: null,
          updatedAt: serverTimestamp(),
        };
        if (!existing) {
          transaction.set(ref, {
            ...requested,
            uid,
            schemaVersion: 1,
            createdAt: serverTimestamp(),
            createdBy: uid,
          });
        } else if (
          existing.status === "cancelled" ||
          existing.status === "reset"
        ) {
          transaction.update(ref, requested);
        } else {
          throw new IdentityConflict();
        }
      });
    },
    async cancelRequest(uid) {
      const ref = recordRef("joinRequests", uid);
      await runTransaction(db, async (transaction) => {
        const request = readIdentity(
          await transaction.get(ref),
          joinRequestSchema,
          true,
        );
        if (request?.status !== "pending") throw new IdentityConflict();
        transaction.update(ref, {
          status: "cancelled",
          updatedAt: serverTimestamp(),
        });
      });
    },
    async reviewRequest(coachUid, uid, status) {
      if (coachUid === uid) throw new IdentityConflict();
      const requestRef = recordRef("joinRequests", uid);
      const memberRef = recordRef("members", uid);
      const rosterRef = recordRef("roster", uid);
      await runTransaction(db, async (transaction) => {
        const request = readIdentity(
          await transaction.get(requestRef),
          joinRequestSchema,
          true,
        );
        if (!request) throw new IdentityConflict();
        const decision = {
          status,
          decidedBy: coachUid,
          decidedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        if (status === "reset") {
          const member = readIdentity(
            await transaction.get(memberRef),
            memberSchema,
            true,
          );
          if (
            request.status !== "denied" &&
            !(
              request.status === "approved" &&
              member?.status === "revoked" &&
              member.role === "player"
            )
          ) {
            throw new IdentityConflict();
          }
          transaction.update(requestRef, decision);
          return;
        }
        if (request.status !== "pending") throw new IdentityConflict();
        if (status === "denied") {
          transaction.update(requestRef, decision);
          return;
        }

        const member = readIdentity(
          await transaction.get(memberRef),
          memberSchema,
          true,
        );
        const roster = readIdentity(
          await transaction.get(rosterRef),
          rosterSchema,
          true,
        );
        if (
          (member &&
            (member.role !== "player" || member.status !== "revoked")) ||
          Boolean(member) !== Boolean(roster) ||
          roster?.active
        ) {
          throw new IdentityConflict();
        }
        const group = member?.group ?? "unassigned";
        const memberUpdate = {
          status: "active",
          approvedBy: coachUid,
          revokedAt: null,
          revokedBy: null,
          updatedAt: serverTimestamp(),
        };
        const rosterUpdate = {
          group,
          active: true,
          displayName: request.displayName,
          updatedAt: serverTimestamp(),
        };

        if (member && roster) {
          transaction.update(memberRef, memberUpdate);
          transaction.update(rosterRef, rosterUpdate);
        } else {
          const audit = {
            schemaVersion: 1,
            createdBy: coachUid,
            createdAt: serverTimestamp(),
          };
          transaction.set(memberRef, {
            ...audit,
            ...memberUpdate,
            uid,
            group,
            role: "player",
            joinedAt: serverTimestamp(),
          });
          transaction.set(rosterRef, { ...audit, ...rosterUpdate, uid });
        }
        transaction.update(requestRef, decision);
      });
    },
    async revokePlayer(coachUid, uid) {
      if (coachUid === uid) throw new IdentityConflict();
      const memberRef = recordRef("members", uid);
      const rosterRef = recordRef("roster", uid);
      await runTransaction(db, async (transaction) => {
        const member = readIdentity(
          await transaction.get(memberRef),
          memberSchema,
          true,
        );
        const roster = readIdentity(
          await transaction.get(rosterRef),
          rosterSchema,
          true,
        );
        const team = readIdentity(await transaction.get(teamRef), teamSchema);
        if (
          !team ||
          member?.role !== "player" ||
          member.status !== "active" ||
          !roster?.active
        ) {
          throw new IdentityConflict();
        }
        transaction.update(memberRef, {
          status: "revoked",
          revokedBy: coachUid,
          revokedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        transaction.update(rosterRef, {
          active: false,
          updatedAt: serverTimestamp(),
        });
        transaction.update(teamRef, { updatedAt: serverTimestamp() });
        if (team.activeSeasonId)
          transaction.set(
            recordRef("rankingState", team.activeSeasonId),
            unpublishedRankingState,
          );
      });
    },
  };
}
