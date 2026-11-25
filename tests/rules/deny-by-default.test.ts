import { invitationKey } from "../../src/domain/identity/invitations";
import { readFile } from "node:fs/promises";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from "@firebase/rules-unit-testing";
import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteApp, initializeApp } from "firebase/app";
import type { FirebaseApp } from "firebase/app";
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  initializeFirestore,
  limit,
  memoryLocalCache,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createIdentityRepository } from "../../src/infrastructure/firebase/identityRepository";
import { createPracticeRepository } from "../../src/infrastructure/firebase/practiceRepository";
import { unpublishedRankingState } from "../../src/domain/golf/rankingPublication";
import { fixtureSeason, fixtureSubmission } from "../fixtures/golf";

let environment: RulesTestEnvironment | undefined;
const testApps: FirebaseApp[] = [];

beforeAll(async () => {
  if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080") {
    throw new Error("Run these tests through npm run test:rules.");
  }
  environment = await initializeTestEnvironment({
    projectId: "demo-redhawks-golf",
    firestore: {
      host: "127.0.0.1",
      port: 8080,
      rules: await readFile(
        new URL("../../firestore.rules", import.meta.url),
        "utf8",
      ),
    },
  });
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const audit = {
      schemaVersion: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: "coach",
    };
    await setDoc(doc(db, "teams/demo-team"), {
      ...audit,
      name: "Demo team",
      timezone: "America/Chicago",
      activeSeasonId: null,
      rankingVisibility: "coachOnly",
      activePolicyId: null,
    });
    for (const [team, uid] of [
      ["demo-team", "coach"],
      ["other-team", "other-coach"],
    ] as const) {
      await setDoc(doc(db, "teams", team, "members", uid), {
        ...audit,
        uid,
        role: "coach",
        status: "active",
        group: "unassigned",
        joinedAt: serverTimestamp(),
        approvedBy: uid,
        revokedAt: null,
        revokedBy: null,
      });
    }
  });
});

afterAll(async () => {
  await Promise.all(testApps.map(deleteApp));
  await environment?.cleanup();
});

describe("Firestore deny-by-default Rules", () => {
  it("denies signed-out gets, lists and creates", async () => {
    if (!environment) throw new Error("Rules test setup failed.");
    const db = environment.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, "teams/demo-team")));
    await assertFails(getDocs(collection(db, "teams")));
    await assertFails(
      setDoc(doc(db, "teams/new-team"), { name: "Another demo team" }),
    );
  });

  it("denies a verified account direct team reads and membership writes", async () => {
    if (!environment) throw new Error("Rules test setup failed.");
    const db = environment
      .authenticatedContext("demo-player", { email_verified: true })
      .firestore();
    await assertFails(getDoc(doc(db, "teams/demo-team")));
    await assertFails(getDocs(collection(db, "teams/demo-team/members")));
    await assertFails(
      setDoc(doc(db, "teams/demo-team/members/demo-player"), {
        role: "player",
      }),
    );
    await assertFails(
      updateDoc(doc(db, "teams/demo-team"), { name: "Changed team" }),
    );
  });
});

function client(
  uid: string,
  verified = true,
  address = uid + "@Example.Test",
  provider: "password" | "custom" = "password",
) {
  if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080") {
    throw new Error("Rules tests require the local Firestore emulator.");
  }
  const app = initializeApp(
    { projectId: "demo-redhawks-golf" },
    "rules-fixture-" + testApps.length,
  );
  testApps.push(app);
  const db = initializeFirestore(app, { localCache: memoryLocalCache() });
  connectFirestoreEmulator(db, "127.0.0.1", 8080, {
    mockUserToken: {
      sub: uid,
      email: address,
      firebase: {
        sign_in_provider: provider,
        identities: { email: [address] },
      },
      email_verified: verified,
    },
  });
  return db;
}

describe("Administrator-approved coach activation", () => {
  const team = "teams/demo-team/";
  const approvals = team + "coachApprovals";
  const profile = (uid: string) => ({
    schemaVersion: 1,
    uid,
    role: "coach",
    status: "active",
    group: "unassigned",
    createdBy: "coach",
    approvedBy: "coach",
    joinedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    revokedAt: null,
    revokedBy: null,
  });
  async function approve(
    uid: string,
    sponsor = "coach",
    daysOld = 0,
    conflict?: string,
  ) {
    if (!environment) throw new Error("Missing test environment");
    const path = approvals + "/" + (await invitationKey(uid + "@example.test"));
    const time = Timestamp.fromMillis(Date.now() - daysOld * 86400000);
    await environment.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, path), {
        schemaVersion: 1,
        createdBy: sponsor,
        createdAt: time,
        updatedAt: time,
      });
      if (conflict)
        await setDoc(doc(db, team + conflict, uid), {
          uid,
          role: "player",
          status: "revoked",
        });
    });
    return path;
  }
  function redeem(
    db: ReturnType<typeof client>,
    uid: string,
    path: string,
    extras = {},
  ) {
    const batch = writeBatch(db);
    batch.set(doc(db, team + "members", uid), { ...profile(uid), ...extras });
    batch.delete(doc(db, path));
    return batch.commit();
  }
  it("requires a private administrator approval, verified exact address and single atomic activation", async () => {
    const uid = "new-staff";
    const db = client(uid);
    const address = uid + "@example.test";
    const path = await approve(uid);
    const other = client("other-staff");
    const coach = client("coach");
    const unverified = client(uid, false);
    const approval = doc(db, path);
    const member = doc(db, team + "members", uid);
    for (const stranger of [other, coach, unverified]) {
      await assertFails(getDocFromServer(doc(stranger, path)));
      await assertFails(
        getDocs(query(collection(stranger, approvals), limit(1))),
      );
      await assertFails(
        setDoc(doc(stranger, approvals, "a".repeat(64)), {
          schemaVersion: 1,
          createdBy: "coach",
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
    }
    await assertFails(getDocFromServer(doc(db, team)));
    await assertFails(updateDoc(approval, { createdBy: uid }));
    await assertFails(deleteDoc(approval));
    await assertFails(setDoc(member, profile(uid)));
    await assertFails(redeem(other, "other-staff", path));
    await assertFails(redeem(unverified, uid, path));
    await assertFails(redeem(client(uid, true, address, "custom"), uid, path));
    await assertFails(redeem(db, "another-uid", path));
    await assertFails(redeem(db, uid, path, { approvedBy: uid }));
    await assertFails(redeem(db, uid, path, { extra: true }));
    await assertFails(redeem(db, uid, path, { group: "jv" }));
    await assertFails(redeem(db, uid, path, { role: "player" }));
    await assertFails(
      redeem(db, uid, path, { createdAt: Timestamp.fromMillis(0) }),
    );
    const repo = createIdentityRepository(db);
    expect(await repo.activateCoachApproval(uid, address)).toBe(true);
    expect((await getDocFromServer(member)).data()).toMatchObject({
      role: "coach",
      uid,
      status: "active",
      approvedBy: "coach",
      createdBy: "coach",
    });
    expect((await getDocFromServer(approval)).exists()).toBe(false);
    await assertSucceeds(
      getDocs(query(collection(db, team + "roster"), limit(1))),
    );
    expect(await repo.activateCoachApproval(uid, address)).toBe(false);
    await assertFails(redeem(client("reused", true, address), "reused", path));
  });
  it("blocks expired approvals, missing sponsors and existing or revoked records", async () => {
    for (const conflict of [
      "expired",
      "sponsor",
      "members",
      "roster",
      "joinRequests",
    ]) {
      const uid = "conflict-" + conflict;
      const db = client(uid);
      const sponsor = conflict === "sponsor" ? "gone" : "coach";
      const path = await approve(
        uid,
        sponsor,
        conflict === "expired" ? 31 : 0,
        ["expired", "sponsor"].includes(conflict) ? undefined : conflict,
      );
      await assertFails(
        redeem(db, uid, path, { approvedBy: sponsor, createdBy: sponsor }),
      );
      expect((await getDocFromServer(doc(db, path))).exists()).toBe(true);
      await assertFails(getDocFromServer(doc(db, team)));
    }
  });
});

async function invite(uid: string, displayName: string, team = "demo-team") {
  const coach = createIdentityRepository(client("coach"), team);
  const inviteId = await invitationKey(uid + "@example.test");
  await coach.invitePlayers("coach", [{ inviteId, displayName }]);
  const issued = (await coach.listInvitations(null)).entries.find(
    (entry) => entry.inviteId === inviteId,
  );
  if (!issued) throw new Error("Missing test invite");
  return issued;
}
describe("membership authorization", () => {
  it("saves a full roster atomically and lists every invitation once", async () => {
    if (!environment) throw new Error("Rules test setup failed.");
    const teamId = "roster-fixture";
    await environment.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      for (const suffix of ["", "/members/coach"]) {
        const sample = await getDoc(doc(db, "teams/demo-team" + suffix));
        const data = sample.data();
        if (!data) throw new Error("Missing fictional team fixture.");
        await setDoc(doc(db, "teams/" + teamId + suffix), data);
      }
    });
    const coach = createIdentityRepository(client("coach"), teamId);
    const entries = await Promise.all(
      Array.from({ length: 60 }, async (_, index) => ({
        displayName: "Sample player " + index,
        inviteId: await invitationKey("roster" + index + "@example.test"),
      })),
    );
    await coach.invitePlayers("coach", entries);
    await expect(
      coach.invitePlayers("coach", [
        {
          displayName: "Extra",
          inviteId: await invitationKey("extra@example.test"),
        },
        ...entries.slice(0, 1),
      ]),
    ).rejects.toThrow(/already has an open invitation/);
    const first = await coach.listInvitations(null);
    const second = await coach.listInvitations(first.nextCursor);
    const last = await coach.listInvitations(second.nextCursor);
    expect(last.nextCursor).toBeNull();
    const actual = [...first.entries, ...second.entries, ...last.entries];
    expect(actual.map((row) => row.inviteId).sort()).toEqual(
      entries.map((row) => row.inviteId).sort(),
    );
  });

  it("binds one invitation to a verified email, exact name and atomic request", async () => {
    const uid = "invited-user";
    const player = client(uid);
    const other = client("another-user");
    const key = await invitationKey(uid + "@example.test");
    const path = "teams/demo-team/invitations/" + key;
    const ref = doc(player, path);
    const request = doc(player, "teams/demo-team/joinRequests", uid);
    const pending = {
      schemaVersion: 1,
      displayName: "Sample Invite",
      uid,
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      status: "pending",
      decidedAt: null,
      decidedBy: null,
    };
    await assertFails(setDoc(request, pending));
    await assertFails(setDoc(request, { ...pending, inviteId: key }));
    await assertFails(setDoc(ref, { ...pending, inviteId: key }));
    const invitation = await invite(uid, pending.displayName);
    await assertFails(getDocFromServer(doc(other, path)));
    await assertFails(getDocFromServer(doc(client(uid, false), path)));
    await assertFails(
      getDocs(
        query(collection(player, "teams/demo-team/invitations"), limit(1)),
      ),
    );
    await assertFails(deleteDoc(ref));
    await assertFails(setDoc(request, { ...pending, inviteId: key }));
    const wrong = writeBatch(player);
    wrong.delete(ref);
    wrong.set(request, { ...pending, displayName: "Wrong", inviteId: key });
    await assertFails(wrong.commit());
    await expect(
      createIdentityRepository(other).submitRequest("another-user", invitation),
    ).rejects.toThrow();
    await createIdentityRepository(player).submitRequest(uid, invitation);
    expect((await getDocFromServer(ref)).exists()).toBe(false);
    await createIdentityRepository(player).cancelRequest(uid);
    await assertFails(
      updateDoc(request, { status: "pending", updatedAt: serverTimestamp() }),
    );
    const fresh = await invite(uid, pending.displayName);
    await createIdentityRepository(client("coach")).withdrawInvitation(fresh);
    await expect(
      createIdentityRepository(player).submitRequest(uid, fresh),
    ).rejects.toThrow();
  });
  it("keeps user preferences private and rejects identity fields", async () => {
    const uid = "fixture-profile-owner";
    const owner = client(uid);
    const coach = client("coach");
    const profile = doc(owner, "users", uid);
    const values = {
      schemaVersion: 1,
      displayName: "Sample Profile",
      preferences: { defaultRoundType: "practice", defaultLength: 9 },
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await assertFails(setDoc(profile, { ...values, role: "coach" }));
    await assertSucceeds(setDoc(profile, values));
    await assertSucceeds(
      updateDoc(profile, {
        "preferences.defaultLength": 18,
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      updateDoc(profile, {
        email: "profile@example.test",
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      updateDoc(profile, { createdBy: "coach", updatedAt: serverTimestamp() }),
    );
    await assertFails(getDocFromServer(doc(coach, "users", uid)));
    await assertFails(getDocs(query(collection(coach, "users"), limit(25))));
    expect(
      (await getDocFromServer(profile)).get("preferences.defaultLength"),
    ).toBe(18);
  });

  it("requires a provisioned team to open or reopen a join request", async () => {
    if (!environment) throw new Error("Rules test setup failed.");
    const uid = "fixture-unprovisioned-applicant";
    const path = `teams/unprovisioned-fixture/joinRequests/${uid}`;
    const applicant = client(uid);
    const request = doc(applicant, path);
    const pending = {
      schemaVersion: 1,
      uid,
      displayName: "Sample Applicant",
      status: "pending",
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      decidedBy: null,
      decidedAt: null,
    };

    expect((await getDocFromServer(request)).exists()).toBe(false);
    await assertFails(setDoc(request, pending));
    await environment.withSecurityRulesDisabled((context) =>
      setDoc(doc(context.firestore(), path), pending),
    );
    await assertSucceeds(
      updateDoc(request, { status: "cancelled", updatedAt: serverTimestamp() }),
    );
    await assertFails(
      updateDoc(request, { status: "pending", updatedAt: serverTimestamp() }),
    );
    expect((await getDocFromServer(request)).get("status")).toBe("cancelled");

    await createIdentityRepository(applicant).submitRequest(
      uid,
      await invite(uid, "Sample Applicant"),
    );
    const provisioned = doc(applicant, "teams/demo-team/joinRequests", uid);
    expect((await getDocFromServer(provisioned)).get("status")).toBe("pending");
  });

  it("allows verified self-service requests and requires exact fields", async () => {
    const uid = "applicant-only";
    const unverified = client(uid, false);
    const player = client(uid);
    const ref = doc(player, "teams/demo-team/joinRequests", uid);
    await assertFails(
      getDocFromServer(doc(unverified, "teams/demo-team/joinRequests", uid)),
    );
    expect((await getDocFromServer(ref)).exists()).toBe(false);
    expect(
      (
        await getDocFromServer(doc(player, "teams/demo-team/members", uid))
      ).exists(),
    ).toBe(false);
    await assertFails(
      setDoc(ref, {
        schemaVersion: 1,
        uid,
        displayName: "Sample Player",
        status: "pending",
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        decidedBy: null,
        decidedAt: null,
        role: "coach",
      }),
    );

    const repository = createIdentityRepository(player);
    await repository.submitRequest(uid, await invite(uid, "Sample Player"));
    expect((await getDocFromServer(ref)).get("status")).toBe("pending");
    await assertFails(
      updateDoc(ref, {
        status: "approved",
        decidedBy: uid,
        decidedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      getDocs(
        query(collection(player, "teams/demo-team/joinRequests"), limit(5)),
      ),
    );
    await assertFails(
      getDocFromServer(
        doc(player, "teams/demo-team/joinRequests/another-player"),
      ),
    );
    await assertFails(getDocFromServer(doc(player, "teams/demo-team")));
    await repository.cancelRequest(uid);
    expect((await getDocFromServer(ref)).get("status")).toBe("cancelled");
  });

  it("requires all approval writes and forbids client coach creation", async () => {
    const uid = "atomic-applicant";
    const player = client(uid);
    const coach = client("coach");
    await createIdentityRepository(player).submitRequest(
      uid,
      await invite(uid, "Sample Entrant"),
    );
    const decision = {
      status: "approved",
      decidedBy: "coach",
      decidedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const request = doc(coach, "teams/demo-team/joinRequests", uid);
    const member = doc(coach, "teams/demo-team/members", uid);
    const roster = doc(coach, "teams/demo-team/roster", uid);
    const audit = {
      schemaVersion: 1,
      createdBy: "coach",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const basePlayer = {
      ...audit,
      uid,
      role: "player",
      status: "active",
      group: "unassigned",
      joinedAt: serverTimestamp(),
      approvedBy: "coach",
      revokedAt: null,
      revokedBy: null,
    };

    const incomplete = writeBatch(coach);
    incomplete.update(request, decision);
    incomplete.set(member, basePlayer);
    await assertFails(incomplete.commit());

    const wrongRole = writeBatch(coach);
    wrongRole.update(request, decision);
    wrongRole.set(member, { ...basePlayer, role: "coach" });
    wrongRole.set(roster, {
      ...audit,
      uid,
      displayName: "Sample Entrant",
      group: "unassigned",
      active: true,
    });
    await assertFails(wrongRole.commit());

    await createIdentityRepository(coach).reviewRequest(
      "coach",
      uid,
      "approved",
    );
    expect((await getDocFromServer(member)).get("role")).toBe("player");
    expect((await getDocFromServer(roster)).get("active")).toBe(true);
    expect(
      (await getDocFromServer(doc(player, "teams/demo-team"))).get("name"),
    ).toBe("Demo team");
    await assertFails(
      getDocFromServer(doc(player, "teams/demo-team/roster/another-player")),
    );
    await assertFails(
      getDocs(query(collection(player, "teams/demo-team/roster"), limit(5))),
    );
  });

  it("applies revocation atomically and requires a coach reset for reapplication", async () => {
    const uid = "revoked-applicant";
    const player = client(uid);
    const coach = client("coach");
    const playerRepository = createIdentityRepository(player);
    const coachRepository = createIdentityRepository(coach);
    await playerRepository.submitRequest(
      uid,
      await invite(uid, "Sample Reapplicant"),
    );
    await coachRepository.reviewRequest("coach", uid, "approved");
    await assertFails(
      updateDoc(doc(coach, "teams/demo-team/members", uid), {
        status: "revoked",
        revokedBy: "coach",
        revokedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
    await coachRepository.revokePlayer("coach", uid);
    expect(
      (await getDocFromServer(doc(player, "teams/demo-team/members", uid))).get(
        "status",
      ),
    ).toBe("revoked");
    await assertFails(getDocFromServer(doc(player, "teams/demo-team")));
    await assertFails(
      getDocFromServer(doc(player, "teams/demo-team/roster", uid)),
    );
    await assertFails(
      updateDoc(doc(player, "teams/demo-team/joinRequests", uid), {
        status: "pending",
        decidedBy: null,
        decidedAt: null,
        updatedAt: serverTimestamp(),
      }),
    );
    await coachRepository.reviewRequest("coach", uid, "reset");
    await playerRepository.submitRequest(
      uid,
      await invite(uid, "Sample Reapplicant"),
    );
    await coachRepository.reviewRequest("coach", uid, "approved");
    expect(
      (await getDocFromServer(doc(player, "teams/demo-team/roster", uid))).get(
        "active",
      ),
    ).toBe(true);
  });

  it("isolates teams and bounds coach collection reads", async () => {
    const coach = client("coach");
    const other = client("other-coach");
    await assertFails(getDocs(collection(coach, "teams/demo-team/roster")));
    await assertFails(
      getDocs(query(collection(coach, "teams/demo-team/roster"), limit(61))),
    );
    await assertSucceeds(
      getDocs(query(collection(coach, "teams/demo-team/roster"), limit(25))),
    );
    await assertFails(getDocFromServer(doc(other, "teams/demo-team")));
    await assertFails(
      getDocs(query(collection(other, "teams/demo-team/members"), limit(25))),
    );
  });

  it("links coach rollover to the calendar and denies writes into the archived season", async () => {
    if (!environment) throw new Error("Rules test setup failed.");
    const teamId = "season-lifecycle-fixture";
    const coach = client("coach");
    const uid = "fixture-season-player";
    const player = client(uid);
    await environment.withSecurityRulesDisabled(async (context) => {
      const admin = context.firestore();
      const team = doc(admin, "teams", teamId);
      const audit = {
        schemaVersion: 1,
        createdBy: "coach",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      const fixture = writeBatch(admin);
      fixture.set(team, {
        ...audit,
        name: "Fictional Season Team",
        timezone: "America/Chicago",
        activeSeasonId: null,
        rankingVisibility: "coachOnly",
        activePolicyId: null,
      });
      fixture.set(doc(team, "members", "coach"), {
        ...audit,
        uid: "coach",
        role: "coach",
        status: "active",
        group: "unassigned",
        joinedAt: serverTimestamp(),
        approvedBy: "coach",
        revokedAt: null,
        revokedBy: null,
      });
      await fixture.commit();
    });
    const coachRepository = createIdentityRepository(coach, teamId);
    await createIdentityRepository(player, teamId).submitRequest(
      uid,
      await invite(uid, "Sample Season Player", teamId),
    );
    await coachRepository.reviewRequest("coach", uid, "approved");
    const team = doc(coach, "teams", teamId);
    const fall = {
      name: "Fictional Fall",
      startsOn: "2026-08-20",
      endsOn: "2026-11-30",
    };
    const spring = {
      name: "Fictional Spring",
      startsOn: "2026-12-01",
      endsOn: "2027-03-31",
    };
    const nextId = "fixture-spring";
    const seasonData = (values: typeof fall, createdBy: string) => ({
      ...values,
      schemaVersion: 1,
      status: "active",
      createdBy,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await assertFails(
      setDoc(doc(team, "seasons", fixtureSeason), seasonData(fall, "coach")),
    );
    await coachRepository.startSeason({
      uid: "coach",
      id: fixtureSeason,
      values: fall,
      expectedActiveSeasonId: null,
    });
    const practice = fixtureSubmission(902, uid);
    const clock = () => new Date("2026-09-25T18:00:00Z");
    await createPracticeRepository(player, team.id, clock).savePractice(
      uid,
      practice,
    );

    const season = doc(team, "seasons", fixtureSeason);
    const expected = (await coachRepository.getTeamContext()).season!;
    const edit = {
      id: fixtureSeason,
      expected,
      startsOn: "2026-08-19",
      endsOn: "2026-11-29",
    };
    await assertFails(
      updateDoc(doc(player, season.path), {
        startsOn: edit.startsOn,
        updatedAt: serverTimestamp(),
      }),
    );
    for (const invalid of [
      { startsOn: "2026-02-30" },
      { endsOn: "2026-08-01" },
      { name: "Other" },
      { createdBy: "another" },
    ])
      await assertFails(
        updateDoc(season, { ...invalid, updatedAt: serverTimestamp() }),
      );
    await expect(
      coachRepository.editSeasonDates({ ...edit, endsOn: "2026-08-22" }),
    ).rejects.toMatchObject({ code: "activity" });
    await coachRepository.editSeasonDates(edit);
    expect((await getDocFromServer(season)).data()).toMatchObject({
      startsOn: edit.startsOn,
      endsOn: edit.endsOn,
      status: "active",
    });
    await expect(
      coachRepository.editSeasonDates({ ...edit, startsOn: "2026-08-17" }),
    ).rejects.toMatchObject({ code: "conflict" });
    await coachRepository.editSeasonDates({
      ...edit,
      ...fall,
      expected: (await coachRepository.getTeamContext()).season!,
    });
    const rollover = (
      db: typeof coach,
      actor: string,
      startsOn: string,
      archive: boolean,
    ) => {
      const root = doc(db, "teams", team.id);
      const batch = writeBatch(db);
      batch.set(
        doc(root, "seasons", nextId),
        seasonData({ ...spring, startsOn }, actor),
      );
      batch.update(root, {
        activeSeasonId: nextId,
        updatedAt: serverTimestamp(),
      });
      if (archive)
        batch.update(doc(root, "seasons", fixtureSeason), {
          status: "archived",
          updatedAt: serverTimestamp(),
        });
      for (const id of [fixtureSeason, nextId])
        batch.set(doc(root, "rankingState", id), unpublishedRankingState);
      return batch.commit();
    };
    await assertFails(rollover(player, uid, spring.startsOn, true));
    await assertFails(rollover(coach, "coach", spring.startsOn, false));
    await assertFails(rollover(coach, "coach", "2026-11-30", true));
    await assertFails(rollover(coach, "coach", "2026-12-32", true));

    const change = {
      uid: "coach",
      id: nextId,
      values: spring,
      expectedActiveSeasonId: fixtureSeason,
    };
    await coachRepository.startSeason(change);
    await coachRepository.startSeason(change);
    expect(await coachRepository.getTeamContext()).toMatchObject({
      team: { activeSeasonId: nextId },
      season: spring,
    });
    const archived = doc(team, "seasons", fixtureSeason);
    expect((await getDocFromServer(archived)).data()).toMatchObject({
      ...fall,
      status: "archived",
    });
    expect(
      (await getDocFromServer(doc(team, "rankingState", fixtureSeason))).data(),
    ).toEqual(unpublishedRankingState);
    expect(
      (await getDocFromServer(doc(team, "rankingState", nextId))).data(),
    ).toEqual(unpublishedRankingState);
    await assertFails(
      updateDoc(archived, { status: "active", updatedAt: serverTimestamp() }),
    );
    await assertFails(
      updateDoc(archived, {
        endsOn: "2026-11-29",
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(deleteDoc(archived));

    const oldScore = doc(player, "teams", team.id, "rounds", practice.roundId);
    const saved = await assertSucceeds(getDocFromServer(oldScore));
    await assertFails(
      setDoc(
        doc(
          player,
          "teams",
          team.id,
          "rounds",
          fixtureSubmission(903, uid).roundId,
        ),
        {
          ...saved.data(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          resultUpdatedAt: serverTimestamp(),
          detailUpdatedAt: serverTimestamp(),
        },
      ),
    );
    expect((await getDocFromServer(oldScore)).get("result.grossScore")).toBe(
      76,
    );
  });
});
