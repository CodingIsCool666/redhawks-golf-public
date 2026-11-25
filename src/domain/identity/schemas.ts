import { z } from "zod";

const id = z.string().min(1).max(128);
const instant = z.number().finite().nonnegative();
export const displayNameSchema = z
  .string()
  .min(1)
  .max(80)
  .refine((name) => name === name.trim() && !/[\r\n\t]/.test(name));

const audit = {
  schemaVersion: z.literal(1),
  createdAt: instant,
  updatedAt: instant,
  createdBy: id,
};

const group = z.enum(["varsity", "jv", "unassigned"]);
export const rankingVisibilitySchema = z.enum(["coachOnly", "team", "ownOnly"]);

export const userSchema = z.strictObject({
  ...audit,
  displayName: displayNameSchema,
  preferences: z.strictObject({
    defaultRoundType: z.enum(["practice", "tournament", "qualifier"]),
    defaultLength: z.union([z.literal(9), z.literal(18)]),
  }),
});

export const teamSchema = z.strictObject({
  ...audit,
  name: z.string().min(1).max(120),
  timezone: z
    .string()
    .min(1)
    .max(64)
    .refine((value) => {
      try {
        new Intl.DateTimeFormat("en-US", { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }),
  activeSeasonId: id.nullable(),
  rankingVisibility: rankingVisibilitySchema,
  activePolicyId: id.nullable(),
});

export const seasonSchema = z
  .strictObject({
    ...audit,
    name: z.string().min(1).max(120),
    startsOn: z.iso.date(),
    endsOn: z.iso.date(),
    status: z.enum(["active", "archived"]),
  })
  .refine((season) => season.startsOn <= season.endsOn);

export const seasonInputSchema = z
  .strictObject({
    name: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .refine((name) => !/[\r\n\t]/.test(name)),
    startsOn: z.iso.date(),
    endsOn: z.iso.date(),
  })
  .refine((season) => season.startsOn <= season.endsOn, {
    path: ["endsOn"],
    message: "Choose an end date on or after the start date.",
  });

export const memberSchema = z
  .strictObject({
    ...audit,
    uid: id,
    role: z.enum(["player", "coach"]),
    status: z.enum(["active", "revoked"]),
    group,
    joinedAt: instant,
    approvedBy: id,
    revokedAt: instant.nullable(),
    revokedBy: id.nullable(),
  })
  .refine((member) =>
    member.status === "active"
      ? member.revokedAt === null && member.revokedBy === null
      : member.revokedAt !== null && member.revokedBy !== null,
  );

export const rosterSchema = z.strictObject({
  ...audit,
  uid: id,
  displayName: displayNameSchema,
  group,
  active: z.boolean(),
});

export const inviteIdSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const coachApprovalSchema = z
  .strictObject(audit)
  .refine((record) => record.createdAt === record.updatedAt);
export const invitationSchema = z.strictObject({
  ...audit,
  inviteId: inviteIdSchema,
  displayName: displayNameSchema,
});
export type Invitation = z.infer<typeof invitationSchema>;

export const joinRequestSchema = z
  .strictObject({
    ...audit,
    uid: id,
    displayName: displayNameSchema,
    inviteId: inviteIdSchema.optional(),
    status: z.enum(["pending", "approved", "denied", "cancelled", "reset"]),
    decidedBy: id.nullable(),
    decidedAt: instant.nullable(),
  })
  .refine((request) =>
    request.status === "pending" || request.status === "cancelled"
      ? request.decidedBy === null && request.decidedAt === null
      : request.decidedBy !== null && request.decidedAt !== null,
  );

export type Team = z.infer<typeof teamSchema>;
export type Season = z.infer<typeof seasonSchema>;
export type SeasonInput = z.infer<typeof seasonInputSchema>;
export type Member = z.infer<typeof memberSchema>;
export type RosterEntry = z.infer<typeof rosterSchema>;
export type JoinRequest = z.infer<typeof joinRequestSchema>;
