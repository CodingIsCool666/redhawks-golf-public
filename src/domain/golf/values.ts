import { z } from "zod";

export const localDateSchema = z.iso.date();
export const documentIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const golfUuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
export const eventIdSchema = z.string().regex(/^[A-Za-z0-9-]{1,80}$/);
export const officialRoundIdSchema = z
  .string()
  .regex(/^o_[A-Za-z0-9-]{1,80}_[A-Za-z0-9-]{1,80}_[A-Za-z0-9_-]{1,128}$/);
export const practiceIdSchema = z
  .string()
  .regex(
    /^p_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );

export const holeKeys = [
  "h01",
  "h02",
  "h03",
  "h04",
  "h05",
  "h06",
  "h07",
  "h08",
  "h09",
  "h10",
  "h11",
  "h12",
  "h13",
  "h14",
  "h15",
  "h16",
  "h17",
  "h18",
] as const;
export type HoleKey = (typeof holeKeys)[number];
export const holeKeySchema = z.enum(holeKeys);
export const holeNumberSchema = z.int().min(1).max(18);
export const roundLengthSchema = z.union([z.literal(9), z.literal(18)]);
export const instantSchema = z.number().nonnegative();

export function sameGolfPayload(a: unknown, b: unknown): boolean {
  function ordered(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(ordered);
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value)
          .sort(([left], [right]) =>
            left < right ? -1 : left === right ? 0 : 1,
          )
          .map(([key, entry]) => [key, ordered(entry)]),
      );
    }
    return value;
  }
  return JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));
}

export const documentAuditFields = {
  schemaVersion: z.literal(1),
  createdBy: documentIdSchema,
  createdAt: instantSchema,
  updatedAt: instantSchema,
};

export function holeKey(number: number): HoleKey {
  return holeKeySchema.parse(holeKeys[number - 1]);
}

export function newPracticeRoundId(): string {
  return practiceIdSchema.parse("p_" + crypto.randomUUID());
}

export function officialRoundId(
  eventId: string,
  eventRoundId: string,
  playerId: string,
): string {
  return (
    "o_" +
    eventIdSchema.parse(eventId) +
    "_" +
    eventIdSchema.parse(eventRoundId) +
    "_" +
    documentIdSchema.parse(playerId)
  );
}

export function localGolfDate(date: Date, timeZone: string): string {
  const fields = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    fields.find((field) => field.type === type)?.value;
  return localDateSchema.parse(
    [part("year")?.padStart(4, "0"), part("month"), part("day")].join("-"),
  );
}

export function recentGolfDates(date: Date, timeZone: string, days: 30 | 90) {
  const through = localGolfDate(date, timeZone);
  // The instant serves as a calendar counter after resolving today's local date.
  const first = new Date(through + "T00:00:00Z");
  first.setUTCDate(first.getUTCDate() - (days - 1));
  return { from: first.toISOString().slice(0, 10), through };
}

export function trimmedText(max: number) {
  return z
    .string()
    .min(1)
    .max(max)
    .refine((value) => value === value.trim() && !/[\r\n\t]/.test(value));
}
