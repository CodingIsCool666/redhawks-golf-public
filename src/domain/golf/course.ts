import { z } from "zod";
import {
  documentAuditFields,
  documentIdSchema,
  holeKey,
  holeKeySchema,
  holeNumberSchema,
  roundLengthSchema,
  trimmedText,
} from "./values";

export const maxTeeSegments = 6;
export const standardSegments = {
  full18: Array.from({ length: 18 }, (_, index) => index + 1),
  front9: Array.from({ length: 9 }, (_, index) => index + 1),
  back9: Array.from({ length: 9 }, (_, index) => index + 10),
} as const;

export const segmentKeySchema = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9-]{0,23}$/);
export const parSchema = z.int().min(2).max(7);
export const parsSchema = z.partialRecord(holeKeySchema, parSchema);
const teeVersionSchema = z.int().min(1);

const segmentFields = {
  holeNumbers: z.array(holeNumberSchema).min(9).max(18),
  pars: parsSchema.nullable(),
  length: roundLengthSchema,
  parTotal: z.int().positive().nullable(),
  courseRatingTenths: z.int().positive().nullable(),
  slopeRating: z.int().min(55).max(155).nullable(),
  ratingCategory: trimmedText(60).nullable(),
  ratingSourceLabel: trimmedText(120).nullable(),
};
const segmentShape = z.strictObject(segmentFields);

function validateSegment(
  segment: z.infer<typeof segmentShape>,
  context: z.RefinementCtx,
) {
  const { holeNumbers, pars, length, parTotal, courseRatingTenths } = segment;
  if (holeNumbers.length !== length || new Set(holeNumbers).size !== length) {
    context.addIssue({
      code: "custom",
      path: ["holeNumbers"],
      message: "Choose exactly the played holes without repeating a hole.",
    });
  }
  if (
    pars === null
      ? parTotal !== null
      : Object.keys(pars).length !== length ||
        holeNumbers.some((hole) => pars[holeKey(hole)] === undefined) ||
        Object.values(pars).reduce((sum, par) => sum + par, 0) !== parTotal
  ) {
    context.addIssue({
      code: "custom",
      path: ["pars"],
      message: "Par must match the played holes and total.",
    });
  }
  if (
    courseRatingTenths !== null &&
    (courseRatingTenths < length * 20 || courseRatingTenths > length * 80)
  ) {
    context.addIssue({
      code: "custom",
      path: ["courseRatingTenths"],
      message: "Check the rating for the selected segment.",
    });
  }
}

export const segmentSchema = segmentShape.superRefine(validateSegment);
export type Segment = z.infer<typeof segmentSchema>;

function matchesStandardSegment(key: string, holes: number[]) {
  const standard = Object.entries(standardSegments).find(
    ([name]) => name === key,
  )?.[1];
  return (
    !standard ||
    (standard.length === holes.length &&
      standard.every((number, index) => holes[index] === number))
  );
}

const courseFields = { name: trimmedText(120), active: z.boolean() };
export const courseInputSchema = z.strictObject(courseFields);
export const courseSchema = z.strictObject({
  ...courseFields,
  ...documentAuditFields,
});
export type CourseInput = z.infer<typeof courseInputSchema>;
export type Course = z.infer<typeof courseSchema> & { id: string };

const teeFields = {
  courseId: documentIdSchema,
  label: trimmedText(80),
  active: z.boolean(),
  ratingCategory: trimmedText(60).nullable(),
  segments: z.record(segmentKeySchema, segmentSchema),
};
const teeShape = z.strictObject(teeFields);

function validateTee(tee: z.infer<typeof teeShape>, context: z.RefinementCtx) {
  const entries = Object.entries(tee.segments);
  if (entries.length < 1 || entries.length > maxTeeSegments) {
    context.addIssue({
      code: "custom",
      path: ["segments"],
      message: "Add between one and six played segments.",
    });
  }
  for (const [key, segment] of entries) {
    if (
      segment.pars === null ||
      !matchesStandardSegment(key, segment.holeNumbers)
    ) {
      context.addIssue({
        code: "custom",
        path: ["segments", key],
        message: "Template segments require the exact played holes and pars.",
      });
    }
  }
}

export const teeInputSchema = teeShape.superRefine(validateTee);
export const teeSchema = z
  .strictObject({
    ...teeFields,
    ...documentAuditFields,
    version: teeVersionSchema,
  })
  .superRefine(validateTee);
export type TeeInput = z.infer<typeof teeInputSchema>;
export type Tee = z.infer<typeof teeSchema> & { id: string };

export const courseSnapshotSchema = z
  .strictObject({
    ...segmentFields,
    courseId: documentIdSchema.nullable(),
    teeId: documentIdSchema.nullable(),
    teeVersion: teeVersionSchema.nullable(),
    courseName: trimmedText(120),
    teeLabel: trimmedText(80).nullable(),
    segmentKey: segmentKeySchema,
  })
  .superRefine((snapshot, context) => {
    validateSegment(snapshot, context);
    if (!matchesStandardSegment(snapshot.segmentKey, snapshot.holeNumbers)) {
      context.addIssue({
        code: "custom",
        path: ["holeNumbers"],
        message: "The selected segment uses different hole numbers.",
      });
    }
    const { courseId, teeId, teeVersion, teeLabel, pars } = snapshot;
    if (
      courseId === null
        ? teeId !== null || teeVersion !== null
        : teeId === null ||
          teeVersion === null ||
          teeLabel === null ||
          pars === null
    ) {
      context.addIssue({
        code: "custom",
        path: ["teeId"],
        message: "The course and tee snapshot must be complete.",
      });
    }
  });
export type CourseSnapshot = z.infer<typeof courseSnapshotSchema>;

export function copyCourseSnapshot(
  course: Course,
  tee: Tee,
  segmentKey: string,
): CourseSnapshot {
  const segment = tee.segments[segmentKey];
  if (!course.active || !tee.active || tee.courseId !== course.id || !segment) {
    throw new Error("Choose an active course, tee, and played segment.");
  }
  return courseSnapshotSchema.parse({
    ...structuredClone(segment),
    courseId: course.id,
    teeId: tee.id,
    teeVersion: tee.version,
    courseName: course.name,
    teeLabel: tee.label,
    segmentKey,
  });
}

export function customPracticeSnapshot(input: {
  courseName: string;
  teeLabel: string | null;
  segmentKey: string;
  holeNumbers: number[];
  pars: z.infer<typeof parsSchema> | null;
}): CourseSnapshot {
  return courseSnapshotSchema.parse({
    ...input,
    length: input.holeNumbers.length,
    parTotal:
      input.pars === null
        ? null
        : Object.values(input.pars).reduce((sum, par) => sum + par, 0),
    courseId: null,
    teeId: null,
    teeVersion: null,
    courseRatingTenths: null,
    slopeRating: null,
    ratingCategory: null,
    ratingSourceLabel: null,
  });
}
