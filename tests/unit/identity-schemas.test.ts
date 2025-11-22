import { Timestamp } from "firebase/firestore";
import { describe, expect, it } from "vitest";
import {
  displayNameSchema,
  joinRequestSchema,
  memberSchema,
  seasonSchema,
  userSchema,
} from "../../src/domain/identity/schemas";
import {
  decodeIdentity,
  InvalidIdentityRecord,
} from "../../src/infrastructure/firebase/identityConverters";

const date = Timestamp.fromMillis(1_796_000_000_000);
const audit = {
  schemaVersion: 1,
  createdAt: date,
  updatedAt: date,
  createdBy: "sample-coach",
};
const member = {
  ...audit,
  uid: "sample-player",
  role: "player",
  status: "active",
  group: "unassigned",
  joinedAt: date,
  approvedBy: "sample-coach",
  revokedBy: null,
  revokedAt: null,
};

describe("identity documents", () => {
  it("converts timestamps while preserving nullable revocation fields", () => {
    const converted = decodeIdentity(member, memberSchema, "sample-player");
    expect(converted.createdAt).toBe(date.toMillis());
    expect(converted.joinedAt).toBe(date.toMillis());
    expect(converted.revokedAt).toBeNull();
    expect(converted.revokedBy).toBeNull();
  });

  it.each([
    { ...member, createdAt: date.toMillis() },
    { ...member, revokedAt: date },
    { ...member, status: "revoked" },
    { ...member, extraField: true },
    { ...member, uid: "another-player" },
  ])("quarantines an invalid persistence document %#", (raw) => {
    expect(() => decodeIdentity(raw, memberSchema, "sample-player")).toThrow(
      InvalidIdentityRecord,
    );
  });

  it("validates date bounds and rejects self-managed roles in user profiles", () => {
    expect(() =>
      decodeIdentity(
        {
          ...audit,
          name: "Fall",
          startsOn: "2026-02-30",
          endsOn: "2026-12-01",
          status: "active",
        },
        seasonSchema,
      ),
    ).toThrow(InvalidIdentityRecord);
    expect(() =>
      decodeIdentity(
        {
          ...audit,
          name: "Fall",
          startsOn: "2026-12-01",
          endsOn: "2026-10-01",
          status: "active",
        },
        seasonSchema,
      ),
    ).toThrow(InvalidIdentityRecord);
    expect(() =>
      decodeIdentity(
        {
          ...audit,
          displayName: "Sample Player",
          preferences: { defaultRoundType: "practice", defaultLength: 9 },
          role: "coach",
        },
        userSchema,
      ),
    ).toThrow(InvalidIdentityRecord);
    expect(displayNameSchema.safeParse(" \t ").success).toBe(false);
  });

  it("requires the decision actor and timestamp for a coach decision", () => {
    const requested = {
      ...audit,
      uid: "sample-player",
      displayName: "Sample Player",
      status: "approved",
      decidedAt: null,
      decidedBy: null,
    };
    expect(() =>
      decodeIdentity(requested, joinRequestSchema, "sample-player"),
    ).toThrow(InvalidIdentityRecord);
    expect(
      decodeIdentity(
        { ...requested, decidedAt: date, decidedBy: "sample-coach" },
        joinRequestSchema,
      ).status,
    ).toBe("approved");
  });
});
