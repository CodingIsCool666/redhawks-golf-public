import { z } from "zod";
import { courseSnapshotSchema } from "./course";
import type { CourseSnapshot } from "./course";
import {
  documentAuditFields,
  documentIdSchema,
  eventIdSchema,
  holeKey,
  holeKeySchema,
  instantSchema,
  localDateSchema,
  officialRoundId,
  officialRoundIdSchema,
  practiceIdSchema,
  trimmedText,
} from "./values";

export const grossScoreSchema = z.int().min(1).max(500);
const revision = z.int().nonnegative();
const nullableCount = z.int().min(0).max(500).nullable();

export const quickCountsSchema = z.strictObject({
  firHits: nullableCount,
  firOpportunities: nullableCount,
  girHits: nullableCount,
  girRecordedHoles: nullableCount,
  putts: nullableCount,
  puttingRecordedHoles: nullableCount,
  threePuttHoles: nullableCount,
  threePuttRecordedHoles: nullableCount,
  scrambleSuccesses: nullableCount,
  scrambleOpportunities: nullableCount,
  penalties: nullableCount,
  penaltyRecordedHoles: nullableCount,
});

export const emptyQuickCounts: Readonly<z.infer<typeof quickCountsSchema>> =
  Object.freeze({
    firHits: null,
    firOpportunities: null,
    girHits: null,
    girRecordedHoles: null,
    putts: null,
    puttingRecordedHoles: null,
    threePuttHoles: null,
    threePuttRecordedHoles: null,
    scrambleSuccesses: null,
    scrambleOpportunities: null,
    penalties: null,
    penaltyRecordedHoles: null,
  });

const holeFields = {
  putts: z.int().min(0).max(100).nullable(),
  fairway: z.enum(["hit", "miss", "na", "unknown"]),
  gir: z.boolean().nullable(),
  penaltyStrokes: z.int().min(0).max(99).nullable(),
};
const strokesSchema = z.int().min(1).max(100);
export const draftHoleSchema = z.strictObject({
  ...holeFields,
  strokes: strokesSchema.nullable(),
});
const holeSchema = z
  .strictObject({ ...holeFields, strokes: strokesSchema })
  .refine(
    (hole) =>
      (hole.putts ?? 0) <= hole.strokes &&
      (hole.penaltyStrokes ?? 0) < hole.strokes &&
      (hole.putts ?? 0) + (hole.penaltyStrokes ?? 0) <= hole.strokes,
    { message: "Putting and penalties must fit within the hole score." },
  );

export const shortGameObservationSchema = z
  .strictObject({
    upAndDown: z.boolean().nullable(),
    proximityFeet: z.int().min(0).max(999).nullable(),
    strokesInside160: strokesSchema.nullable(),
  })
  .refine((value) => Object.values(value).some((stat) => stat !== null));

export const shortGameSchema = z
  .partialRecord(holeKeySchema, shortGameObservationSchema)
  .refine((holes) => Object.keys(holes).length > 0);

export type ShortGameObservation = z.infer<typeof shortGameObservationSchema>;
export type ShortGameCard = z.infer<typeof shortGameSchema>;

export function shortGameMatchesHoles(
  card: ShortGameCard | undefined,
  holeNumbers: readonly number[],
) {
  if (!card) return true;
  const keys = new Set<string>(holeNumbers.map(holeKey));
  return Object.keys(card).every((key) => keys.has(key));
}

export function recordedStrokesInside160(card: ShortGameCard | undefined) {
  return Object.values(card ?? {}).reduce(
    (total, entry) => total + (entry.strokesInside160 ?? 0),
    0,
  );
}

const quickDetailSchema = z.strictObject({
  mode: z.literal("quick"),
  reportedGross: grossScoreSchema,
  counts: quickCountsSchema,
  shortGame: shortGameSchema.optional(),
});
const detailedDetailSchema = z.strictObject({
  mode: z.literal("detailed"),
  reportedGross: grossScoreSchema,
  holes: z.partialRecord(holeKeySchema, holeSchema),
  shortGame: shortGameSchema.optional(),
});
const practiceDetailSchema = z.discriminatedUnion("mode", [
  quickDetailSchema,
  detailedDetailSchema,
]);
const detailSchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("none") }),
  quickDetailSchema,
  detailedDetailSchema,
]);
export type PracticeDetail = z.infer<typeof practiceDetailSchema>;
type RoundDetail = z.infer<typeof detailSchema>;

function pairValid(
  value: number | null,
  coverage: number | null,
  maximumCoverage: number,
  score?: number,
) {
  if (value === null || coverage === null)
    return value === null && coverage === null;
  return (
    coverage <= maximumCoverage &&
    value <= (coverage === 0 ? 0 : (score ?? coverage))
  );
}

function detailFits(detail: PracticeDetail, snapshot: CourseSnapshot): boolean {
  const { length, pars } = snapshot;
  if (
    !shortGameMatchesHoles(detail.shortGame, snapshot.holeNumbers) ||
    recordedStrokesInside160(detail.shortGame) > detail.reportedGross
  )
    return false;
  if (detail.mode === "quick") {
    const c = detail.counts;
    const possibleFairways =
      pars === null
        ? length
        : Object.values(pars).filter((par) => par !== 3).length;
    const knownMisses =
      c.girRecordedHoles === length && c.girHits !== null
        ? length - c.girHits
        : length;
    return (
      pairValid(c.firHits, c.firOpportunities, possibleFairways) &&
      pairValid(c.girHits, c.girRecordedHoles, length) &&
      pairValid(
        c.putts,
        c.puttingRecordedHoles,
        length,
        detail.reportedGross,
      ) &&
      pairValid(
        c.threePuttHoles,
        c.threePuttRecordedHoles,
        c.puttingRecordedHoles ?? length,
      ) &&
      pairValid(c.scrambleSuccesses, c.scrambleOpportunities, knownMisses) &&
      pairValid(
        c.penalties,
        c.penaltyRecordedHoles,
        length,
        detail.reportedGross,
      )
    );
  }
  return (
    pars !== null &&
    Object.keys(detail.holes).length === length &&
    snapshot.holeNumbers.every((number) => {
      const key = holeKey(number);
      const hole = detail.holes[key];
      return (
        hole !== undefined &&
        (detail.shortGame?.[key]?.strokesInside160 ?? 0) <= hole.strokes &&
        (pars[key] === 3 ? hole.fairway === "na" : hole.fairway !== "na")
      );
    }) &&
    Object.values(detail.holes).reduce((sum, hole) => sum + hole.strokes, 0) ===
      detail.reportedGross
  );
}

export function scoreOnlyDetail(gross: number): PracticeDetail {
  return quickDetailSchema.parse({
    mode: "quick",
    reportedGross: gross,
    counts: emptyQuickCounts,
  });
}

const practiceResultSchema = z.strictObject({
  outcome: z.literal("completed"),
  grossScore: grossScoreSchema,
  source: z.literal("player"),
  confirmedAt: z.null(),
  confirmedBy: z.null(),
  externalKey: z.null(),
});

const confirmedOutcomes = [
  "completed",
  "dns",
  "wd",
  "dq",
  "cancelled",
] as const;
export const coachResultInputSchema = z
  .strictObject({
    outcome: z.enum(confirmedOutcomes),
    grossScore: grossScoreSchema.nullable(),
  })
  .refine(
    (result) =>
      (result.outcome === "completed") === (result.grossScore !== null),
    {
      path: ["grossScore"],
      message: "Enter a score for a completed round.",
    },
  );
export type CoachResultInput = z.infer<typeof coachResultInputSchema>;

export const officialResultSchema = z
  .strictObject({
    outcome: z.enum(["pending", ...confirmedOutcomes]),
    grossScore: grossScoreSchema.nullable(),
    confirmedAt: instantSchema.nullable(),
    confirmedBy: documentIdSchema.nullable(),
    source: z.enum(["coach", "csv", "api"]),
    externalKey: trimmedText(256).nullable(),
  })
  .refine(
    (result) =>
      (result.outcome === "completed") === (result.grossScore !== null) &&
      (result.outcome === "pending"
        ? result.confirmedAt === null &&
          result.confirmedBy === null &&
          result.source === "coach"
        : result.confirmedAt !== null && result.confirmedBy !== null) &&
      (result.source !== "coach" || result.externalKey === null),
    { message: "The official outcome, score and confirmation must agree." },
  );

const roundFields = {
  ...documentAuditFields,
  recordState: z.literal("active"),
  playerId: documentIdSchema,
  seasonId: documentIdSchema,
  playedOn: localDateSchema,
  courseSnapshot: courseSnapshotSchema,
  resultUpdatedAt: instantSchema,
};

const practiceAuthority = z
  .strictObject({
    ...roundFields,
    kind: z.literal("practice"),
    result: practiceResultSchema,
    resultRevision: revision.min(1),
    eventId: z.null(),
    eventRoundId: z.null(),
    eventSequence: z.null(),
    groupAtPlay: z.null(),
    lastCorrectionId: z.null(),
  })
  .refine((round) => round.createdBy === round.playerId);

const officialAuthority = z
  .strictObject({
    ...roundFields,
    kind: z.enum(["tournament", "qualifier"]),
    result: officialResultSchema,
    resultRevision: revision,
    eventId: eventIdSchema,
    eventRoundId: eventIdSchema,
    eventSequence: z.int().positive(),
    groupAtPlay: z.enum(["varsity", "jv", "unassigned"]).nullable(),
    lastCorrectionId: documentIdSchema.nullable(),
  })
  .refine((round) => round.courseSnapshot.teeId !== null);

const authority = z.discriminatedUnion("kind", [
  practiceAuthority,
  officialAuthority,
]);

const submittedDetailSchema = z
  .strictObject({
    detail: detailSchema,
    detailRevision: revision,
    detailUpdatedAt: instantSchema.nullable(),
    detailUpdatedBy: documentIdSchema.nullable(),
  })
  .refine((part) =>
    part.detail.mode === "none"
      ? part.detailRevision === 0 &&
        part.detailUpdatedAt === null &&
        part.detailUpdatedBy === null
      : part.detailRevision >= 1 &&
        part.detailUpdatedAt !== null &&
        part.detailUpdatedBy !== null,
  );

const deletionSchema = z.strictObject({
  schemaVersion: z.literal(1),
  recordState: z.literal("deleted"),
  kind: z.literal("practice"),
  playerId: documentIdSchema,
  seasonId: documentIdSchema,
  deletedAt: instantSchema,
});

export type PracticeRound = z.infer<typeof practiceAuthority> &
  z.infer<typeof submittedDetailSchema> & {
    id: string;
    detail: PracticeDetail;
  };
export type OfficialRound = z.infer<typeof officialAuthority> & {
  id: string;
  supplemental:
    | { status: "invalid"; detailRevision: number | null }
    | (z.infer<typeof submittedDetailSchema> & {
        status: "absent" | "matches" | "mismatch" | "unconfirmed";
      });
};
export type ActiveRound = PracticeRound | OfficialRound;
export type RoundRecord =
  ActiveRound | (z.infer<typeof deletionSchema> & { id: string });

const inputRecord = z.record(z.string(), z.unknown());

export function decodeRound(id: string, input: unknown): RoundRecord {
  const data = inputRecord.parse(input);
  if (data.recordState === "deleted") {
    return { ...deletionSchema.parse(data), id: practiceIdSchema.parse(id) };
  }
  const {
    detail,
    detailRevision,
    detailUpdatedAt,
    detailUpdatedBy,
    ...rawAuthority
  } = data;
  const core = authority.parse(rawAuthority);
  const submitted = submittedDetailSchema.safeParse({
    detail,
    detailRevision,
    detailUpdatedAt,
    detailUpdatedBy,
  });

  function fits(part: { detail: RoundDetail; detailUpdatedBy: string | null }) {
    return (
      part.detail.mode === "none" ||
      (part.detailUpdatedBy === core.playerId &&
        detailFits(part.detail, core.courseSnapshot))
    );
  }

  if (core.kind === "practice") {
    if (
      !submitted.success ||
      submitted.data.detail.mode === "none" ||
      submitted.data.detailRevision !== core.resultRevision ||
      submitted.data.detail.reportedGross !== core.result.grossScore ||
      !fits(submitted.data)
    ) {
      throw new RoundValidationError();
    }
    return {
      ...core,
      ...submitted.data,
      detail: submitted.data.detail,
      id: practiceIdSchema.parse(id),
    };
  }
  if (id !== officialRoundId(core.eventId, core.eventRoundId, core.playerId))
    throw new RoundValidationError();
  if (!submitted.success || !fits(submitted.data)) {
    const savedRevision = revision.safeParse(detailRevision);
    return {
      ...core,
      id,
      supplemental: {
        status: "invalid",
        detailRevision: savedRevision.data ?? null,
      },
    };
  }
  const part = submitted.data;
  const status =
    part.detail.mode === "none"
      ? "absent"
      : core.result.outcome !== "completed"
        ? "unconfirmed"
        : core.result.grossScore === part.detail.reportedGross
          ? "matches"
          : "mismatch";
  return { ...core, id, supplemental: { ...part, status } };
}

export class RoundValidationError extends Error {
  constructor() {
    super("Round values are inconsistent.");
    this.name = "RoundValidationError";
  }
}

export const practiceSubmissionSchema = z
  .strictObject({
    roundId: practiceIdSchema,
    playerId: documentIdSchema,
    seasonId: documentIdSchema,
    playedOn: localDateSchema,
    courseSnapshot: courseSnapshotSchema,
    detail: practiceDetailSchema,
    baseResultRevision: revision.min(1).nullable(),
    baseDetailRevision: revision.min(1).nullable(),
  })
  .superRefine((data, context) => {
    if (data.baseResultRevision !== data.baseDetailRevision) {
      context.addIssue({
        code: "custom",
        path: ["baseDetailRevision"],
        message: "Practice revisions must match.",
      });
    }
    if (!detailFits(data.detail, data.courseSnapshot)) {
      context.addIssue({
        code: "custom",
        path: ["detail"],
        message: "Check the score and recorded coverage.",
      });
    }
  });
export type PracticeSubmission = z.infer<typeof practiceSubmissionSchema>;

export const officialDetailSubmissionSchema = z
  .strictObject({
    roundId: officialRoundIdSchema,
    playerId: documentIdSchema,
    seasonId: documentIdSchema,
    playedOn: localDateSchema,
    courseSnapshot: courseSnapshotSchema,
    detail: practiceDetailSchema,
    baseResultRevision: revision,
    baseDetailRevision: revision,
  })
  .refine((data) => detailFits(data.detail, data.courseSnapshot), {
    path: ["detail"],
    message: "Check the score and recorded coverage.",
  });
export type OfficialDetailSubmission = z.infer<
  typeof officialDetailSubmissionSchema
>;
