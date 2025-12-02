import type { DocumentSnapshot } from "firebase/firestore";
import type { z } from "zod";
import { timestampFields } from "./timestamps";

const fields = [
  "createdAt",
  "updatedAt",
  "joinedAt",
  "decidedAt",
  "revokedAt",
] as const;

export class InvalidIdentityRecord extends Error {
  constructor() {
    super("Invalid identity document.");
    this.name = "InvalidIdentityRecord";
  }
}

export function decodeIdentity<T>(
  raw: unknown,
  schema: z.ZodType<T>,
  uid?: string,
): T {
  const mapped = timestampFields(raw, fields);
  if (!mapped) throw new InvalidIdentityRecord();
  const validated = schema.safeParse(mapped);
  if (!validated.success || (uid !== undefined && mapped.uid !== uid)) {
    throw new InvalidIdentityRecord();
  }
  return validated.data;
}

export function readIdentity<T>(
  snapshot: DocumentSnapshot,
  schema: z.ZodType<T>,
  ownId = false,
): T | null {
  return snapshot.exists()
    ? decodeIdentity(snapshot.data(), schema, ownId ? snapshot.id : undefined)
    : null;
}
