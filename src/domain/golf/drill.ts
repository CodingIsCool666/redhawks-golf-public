import { z } from "zod";
import {
  documentAuditFields,
  documentIdSchema,
  instantSchema,
  trimmedText,
} from "./values";

export const drillCategorySchema = z.enum([
  "putting",
  "shortGame",
  "approach",
  "driving",
  "courseManagement",
  "other",
]);

const drillTitleFields = {
  title: trimmedText(120),
  category: drillCategorySchema,
};

export const drillSchema = z.strictObject({
  ...documentAuditFields,
  ...drillTitleFields,
  active: z.boolean(),
  currentVersionId: documentIdSchema,
});

const protocolText = z
  .string()
  .min(1)
  .max(1000)
  .refine((value) => value === value.trim());
const protocolFields = {
  ...drillTitleFields,
  setup: protocolText,
  instructions: protocolText,
  estimatedMinutes: z.int().positive().nullable(),
};
const successFields = {
  measurementType: z.literal("successCount"),
  attemptsRequired: z.int().positive(),
  targetSuccesses: z.int().nonnegative().nullable(),
  targetStrokes: z.null(),
};
const strokeFields = {
  measurementType: z.literal("strokeCount"),
  attemptsRequired: z.null(),
  targetSuccesses: z.null(),
  targetStrokes: z.int().positive().nullable(),
};

function withinAttempts(protocol: {
  attemptsRequired: number | null;
  targetSuccesses: number | null;
}) {
  return (
    protocol.targetSuccesses === null ||
    (protocol.attemptsRequired !== null &&
      protocol.targetSuccesses <= protocol.attemptsRequired)
  );
}

const targetError = {
  path: ["targetSuccesses"],
  message: "The target cannot exceed the number of attempts.",
};

export const drillProtocolSchema = z
  .discriminatedUnion("measurementType", [
    z.strictObject({ ...protocolFields, ...successFields }),
    z.strictObject({ ...protocolFields, ...strokeFields }),
  ])
  .refine(withinAttempts, targetError);

const versionFields = {
  schemaVersion: z.literal(1),
  drillId: documentIdSchema,
  versionNumber: z.int().positive(),
  createdBy: documentIdSchema,
  createdAt: instantSchema,
};

export const drillVersionSchema = z
  .discriminatedUnion("measurementType", [
    z.strictObject({ ...versionFields, ...protocolFields, ...successFields }),
    z.strictObject({ ...versionFields, ...protocolFields, ...strokeFields }),
  ])
  .refine(withinAttempts, targetError)
  .readonly();

export type Drill = z.infer<typeof drillSchema>;
export type DrillProtocol = z.infer<typeof drillProtocolSchema>;
export type DrillVersion = z.infer<typeof drillVersionSchema>;

export class DrillConflict extends Error {
  constructor() {
    super("The drill changed. Open the latest version and try again.");
    this.name = "DrillConflict";
  }
}

export function versionDrill(
  drillId: string,
  protocol: DrillProtocol,
  audit: Pick<DrillVersion, "createdBy" | "createdAt">,
  previous: DrillVersion | null,
) {
  if (previous && previous.drillId !== drillId) throw new DrillConflict();
  return drillVersionSchema.parse({
    ...protocol,
    ...audit,
    schemaVersion: 1,
    drillId,
    versionNumber: (previous?.versionNumber ?? 0) + 1,
  });
}
