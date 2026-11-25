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
import {
  demoTeamId,
  SeasonChangeError,
  InvitationError,
} from "../../application/identity/repository";
import { unpublishedRankingState } from "../../domain/golf/rankingPublication";
import { documentIdSchema } from "../../domain/golf/values";
import type {
  IdentityRead,
  IdentityRepository,
  SeasonEntry,
} from "../../application/identity/repository";
import {
  coachApprovalSchema,
  invitationSchema,
  joinRequestSchema,
  memberSchema,
  rosterSchema,
  seasonInputSchema,
  seasonSchema,
  teamSchema,
} from "../../domain/identity/schemas";
import { decodeIdentity, readIdentity } from "./identityConverters";

import { editSeasonDates } from "./seasonDates";
import { invitationKey, inviteLimit } from "../../domain/identity/invitations";
import type { Invitation } from "../../domain/identity/schemas";
const pageSize = 25;

class IdentityConflict extends Error {
  constructor() {
    super("Team access changed. Refresh and try again.");
    this.name = "IdentityConflict";
  }
}

function currentInvite(live: Invitation | null, expected: Invitation) {
  if (
    !live ||
    live.inviteId !== expected.inviteId ||
    live.createdAt !== expected.createdAt ||
    live.displayName !== expected.displayName
  )
    throw new InvitationError(
      "This invitation changed. Refresh and check team access.",
    );
}
export function createIdentityRepository(
  db: Firestore,
  teamId = demoTeamId,
): IdentityRepository {
  const teamRef = doc(db, "teams", teamId);
  const recordRef = (collectionName: string, uid: string) =>
    doc(teamRef, collectionName, uid);

  async function listSeasons() {
    const entries: SeasonEntry[] = [];
    const source = query(
      collection(teamRef, "seasons"),
      orderBy("startsOn", "desc"),
      orderBy(documentId(), "desc"),
      limit(pageSize),
    );
    let current = source;
    while (true) {
      const page = await getDocsFromServer(current);
      if (page.metadata.hasPendingWrites)
        throw new SeasonChangeError("conflict");
      for (const season of page.docs) {
        entries.push({
          id: documentIdSchema.parse(season.id),
          season: decodeIdentity(season.data(), seasonSchema),
        });
      }
      const last = page.docs.at(-1);
      if (!last || page.size < pageSize) return entries;
      current = query(source, startAfter(last));
    }
  }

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
            value: readIdentity(
              snapshot,
              schema,
              collectionName !== "invitations",
            ),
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
        decodeIdentity(
          snapshot.data(),
          schema,
          collectionName === "invitations" ? undefined : snapshot.id,
        ),
      ),
      nextCursor:
        page.size === pageSize ? (page.docs.at(-1)?.id ?? null) : null,
    };
  }

  return {
    async activateCoachApproval(uid, email) {
      const approvalRef = recordRef(
        "coachApprovals",
        await invitationKey(email),
      );
      return runTransaction(db, async (tx) => {
        const approval = readIdentity(
          await tx.get(approvalRef),
          coachApprovalSchema,
        );
        if (!approval) return false;
        const memberRef = recordRef("members", uid);
        if ((await tx.get(memberRef)).exists()) throw new IdentityConflict();
        tx.set(memberRef, {
          schemaVersion: 1,
          uid,
          role: "coach",
          status: "active",
          group: "unassigned",
          createdBy: approval.createdBy,
          approvedBy: approval.createdBy,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          joinedAt: serverTimestamp(),
          revokedAt: null,
          revokedBy: null,
        });
        tx.delete(approvalRef);
        return true;
      });
    },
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
    listSeasons,
    editSeasonDates: (input) => editSeasonDates(teamRef, listSeasons, input),
    watchInvitation: (id, receive) =>
      watch("invitations", id, invitationSchema, receive),
    listInvitations: (cursor) =>
      listPage("invitations", cursor, invitationSchema),
    async invitePlayers(coachUid, entries) {
      if (
        !entries.length ||
        entries.length > inviteLimit ||
        new Set(entries.map((row) => row.inviteId)).size !== entries.length
      )
        throw new InvitationError(
          "Check the roster size and remove duplicate addresses.",
        );
      const invites = entries.map((row) =>
        invitationSchema.parse({
          ...row,
          createdBy: coachUid,
          createdAt: 0,
          updatedAt: 0,
          schemaVersion: 1,
        }),
      );
      await runTransaction(db, async (tx) => {
        const refs = invites.map((item) =>
          recordRef("invitations", item.inviteId),
        );
        const existing = await Promise.all(refs.map((ref) => tx.get(ref)));
        const duplicate = existing.findIndex((doc) => doc.exists());
        if (duplicate !== -1)
          throw new InvitationError(
            `Row ${duplicate + 1} already has an open invitation. Remove that row and try again.`,
          );
        refs.forEach((ref, i) =>
          tx.set(ref, {
            ...invites[i],
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        );
      });
    },
    async withdrawInvitation(invitation) {
      const ref = recordRef("invitations", invitation.inviteId);
      await runTransaction(db, async (tx) => {
        currentInvite(
          readIdentity(await tx.get(ref), invitationSchema),
          invitation,
        );
        tx.delete(ref);
      });
    },
    async startSeason({ uid, id, values, expectedActiveSeasonId }) {
      const input = seasonInputSchema.parse(values);
      const nextId = documentIdSchema.parse(id);
      const newSeason = recordRef("seasons", nextId);
      const coachUid = documentIdSchema.parse(uid);
      const existingDates = await listSeasons();
      if (
        existingDates.some(
          ({ id, season }) =>
            id !== nextId &&
            input.startsOn <= season.endsOn &&
            input.endsOn >= season.startsOn,
        )
      ) {
        throw new SeasonChangeError("overlap");
      }
      await runTransaction(db, async (transaction) => {
        const [teamSnapshot, next] = await Promise.all([
          transaction.get(teamRef),
          transaction.get(newSeason),
        ]);
        const team = readIdentity(teamSnapshot, teamSchema);
        const existing = readIdentity(next, seasonSchema);
        if (
          team?.activeSeasonId === nextId &&
          existing?.status === "active" &&
          existing.createdBy === coachUid &&
          existing.name === input.name &&
          existing.startsOn === input.startsOn &&
          existing.endsOn === input.endsOn
        )
          return;
        if (!team || team.activeSeasonId !== expectedActiveSeasonId || existing)
          throw new SeasonChangeError("conflict");
        const previousRef = team.activeSeasonId
          ? recordRef("seasons", team.activeSeasonId)
          : null;
        if (previousRef) {
          const previous = readIdentity(
            await transaction.get(previousRef),
            seasonSchema,
          );
          if (previous?.status !== "active")
            throw new SeasonChangeError("conflict");
          if (input.startsOn <= previous.endsOn)
            throw new SeasonChangeError("overlap");
          transaction.update(previousRef, {
            status: "archived",
            updatedAt: serverTimestamp(),
          });
          transaction.set(
            recordRef("rankingState", previousRef.id),
            unpublishedRankingState,
          );
        }
        transaction.set(newSeason, {
          ...input,
          status: "active",
          schemaVersion: 1,
          createdBy: coachUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        transaction.update(teamRef, {
          activeSeasonId: nextId,
          updatedAt: serverTimestamp(),
        });
        transaction.set(
          recordRef("rankingState", nextId),
          unpublishedRankingState,
        );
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
    async submitRequest(uid, invitation) {
      const { displayName, inviteId } = invitationSchema.parse(invitation);
      const invite = recordRef("invitations", inviteId);
      const ref = recordRef("joinRequests", uid);
      await runTransaction(db, async (transaction) => {
        const existing = readIdentity(
          await transaction.get(ref),
          joinRequestSchema,
          true,
        );
        currentInvite(
          readIdentity(await transaction.get(invite), invitationSchema),
          invitation,
        );
        transaction.delete(invite);
        const requested = {
          inviteId,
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

        if (!request.inviteId) throw new IdentityConflict();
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
