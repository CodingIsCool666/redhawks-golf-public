import { expect, it } from "vitest";
import { assignmentIdSchema } from "../../src/domain/golf/drillAssignment";
import {
  drillResultIdSchema,
  drillResultRecordSchema,
  measureDrillResult,
} from "../../src/domain/golf/drillResult";

it("formats the measured total with exact attempts and null fields for the other score", () => {
  expect(measureDrillResult("successCount", 10, 0)).toMatchObject({
    success: true,
    data: {
      measurementType: "successCount",
      attempts: 10,
      successes: 0,
      strokes: null,
    },
  });
  expect(measureDrillResult("successCount", 10, 11).success).toBe(false);
  expect(measureDrillResult("strokeCount", null, 0).success).toBe(false);
  expect(measureDrillResult("strokeCount", null, 7)).toMatchObject({
    success: true,
    data: {
      measurementType: "strokeCount",
      attempts: null,
      successes: null,
      strokes: 7,
    },
  });
});

it("keeps normalized result IDs and minimal removal records", () => {
  const canonical = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  for (const schema of [assignmentIdSchema, drillResultIdSchema]) {
    expect(schema.safeParse(canonical).success).toBe(true);
    expect(schema.safeParse(canonical.toUpperCase()).success).toBe(false);
  }
  const removed = {
    schemaVersion: 1,
    recordState: "deleted",
    seasonId: "fall",
    playerId: "fictional-player",
    revision: 2,
    createdAt: 0,
    updatedAt: 1,
    createdBy: "fictional-player",
  };
  expect(drillResultRecordSchema.safeParse(removed).success).toBe(true);
  expect(
    drillResultRecordSchema.safeParse({ ...removed, notes: "Removed notes" })
      .success,
  ).toBe(false);
});
