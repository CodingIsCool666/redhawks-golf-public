import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { z } from "zod";
import {
  DrillConflict,
  drillProtocolSchema,
  versionDrill,
} from "../../src/domain/golf/drill";
import { documentIdSchema } from "../../src/domain/golf/values";

const protocol = {
  title: "Three-foot putts",
  category: "putting",
  setup: "Mark four spots around one hole.",
  instructions: "Hit five putts from each spot.\nRecord the number holed.",
  estimatedMinutes: 10,
  measurementType: "successCount",
  attemptsRequired: 20,
  targetSuccesses: 18,
  targetStrokes: null,
} as const;
const audit = { createdBy: "sample-coach", createdAt: 1000 };

it("validates all six fictional protocols and both measurement types", async () => {
  const raw: unknown = JSON.parse(
    await readFile(resolve("scripts/fixtures/sample-drills.json"), "utf8"),
  );
  const drills = z
    .array(
      z.strictObject({ id: documentIdSchema, protocol: drillProtocolSchema }),
    )
    .length(6)
    .parse(raw);
  expect(new Set(drills.map((drill) => drill.id)).size).toBe(6);
  expect(
    new Set(drills.map((drill) => drill.protocol.measurementType)),
  ).toEqual(new Set(["successCount", "strokeCount"]));
  expect(
    drills.every(
      ({ id, protocol }) =>
        versionDrill(id, protocol, audit, null).versionNumber === 1,
    ),
  ).toBe(true);
});

it("creates a new immutable version and preserves its prior protocol", () => {
  const first = versionDrill("putting", protocol, audit, null);
  const second = versionDrill(
    "putting",
    { ...protocol, attemptsRequired: 10, targetSuccesses: 9 },
    { ...audit, createdAt: 2000 },
    first,
  );
  expect(second).toMatchObject({
    versionNumber: 2,
    attemptsRequired: 10,
    targetSuccesses: 9,
  });
  expect(Object.isFrozen(first)).toBe(true);
  expect(first).toMatchObject({
    versionNumber: 1,
    attemptsRequired: 20,
    targetSuccesses: 18,
  });
  expect(() => versionDrill("other", protocol, audit, first)).toThrow(
    DrillConflict,
  );
});

it("keeps unused values null and validates targets against the measurement", () => {
  expect(
    drillProtocolSchema.parse({ ...protocol, targetSuccesses: 0 })
      .targetSuccesses,
  ).toBe(0);
  expect(
    drillProtocolSchema.safeParse({ ...protocol, targetSuccesses: 21 }).success,
  ).toBe(false);
  expect(
    drillProtocolSchema.safeParse({ ...protocol, targetStrokes: 4 }).success,
  ).toBe(false);
  expect(
    drillProtocolSchema.safeParse({ ...protocol, instructions: "\n  " })
      .success,
  ).toBe(false);
  const stroke = {
    ...protocol,
    measurementType: "strokeCount",
    attemptsRequired: null,
    targetSuccesses: null,
    targetStrokes: 4,
  };
  expect(drillProtocolSchema.parse(stroke)).toEqual(stroke);
  expect(
    drillProtocolSchema.safeParse({ ...stroke, attemptsRequired: 1 }).success,
  ).toBe(false);
});
