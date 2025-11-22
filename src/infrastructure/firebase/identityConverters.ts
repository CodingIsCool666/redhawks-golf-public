import { Timestamp } from "firebase/firestore";
import type { DocumentSnapshot } from "firebase/firestore";
import { z } from "zod";

const fields = [
  "createdAt",
  "updatedAt",
  "joinedAt",
  "decidedAt",
  "revokedAt",
] as const;
const record = z.record(z.string(), z.unknown());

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
  const decoded = record.safeParse(raw);
  if (!decoded.success) throw new InvalidIdentityRecord();
  const mapped = { ...decoded.data };
  for (const field of fields) {
    if (!Object.hasOwn(mapped, field) || mapped[field] === null) continue;
    const value = mapped[field];
    if (!(value instanceof Timestamp)) throw new InvalidIdentityRecord();
    mapped[field] = value.toMillis();
  }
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
