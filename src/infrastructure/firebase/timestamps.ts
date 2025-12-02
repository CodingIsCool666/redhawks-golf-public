import { Timestamp } from "firebase/firestore";
import { z } from "zod";

const record = z.record(z.string(), z.unknown());

export function timestampFields(
  raw: unknown,
  fields: readonly string[],
): Record<string, unknown> | null {
  const parsed = record.safeParse(raw);
  if (!parsed.success) return null;
  const mapped = { ...parsed.data };
  for (const field of fields) {
    if (!Object.hasOwn(mapped, field) || mapped[field] === null) continue;
    const value = mapped[field];
    if (!(value instanceof Timestamp)) return null;
    mapped[field] = value.toMillis();
  }
  return mapped;
}
