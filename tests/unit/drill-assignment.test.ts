import { expect, it } from "vitest";
import { versionDrill } from "../../src/domain/golf/drill";
import {
  assignmentRecipientsSchema,
  assignmentTermsSchema,
  drillAssignmentSchema,
  matchesAssignmentProtocol,
} from "../../src/domain/golf/drillAssignment";

const id = "putting-circle";
const terms = {
  drillId: id,
  title: "Fictional putting circle",
  seasonId: "fall",
  versionId: "putting-circle-v1",
  requiredSessions: 1,
  startsOn: "2026-12-01",
  dueOn: null,
  targetSuccesses: 0,
  targetStrokes: null,
} as const;
const protocol = versionDrill(
  id,
  {
    title: terms.title,
    category: "putting",
    setup: "Mark a three-foot putt.",
    instructions: "Hit ten shots and count the makes.",
    estimatedMinutes: null,
    measurementType: "successCount",
    attemptsRequired: 10,
    targetSuccesses: 8,
    targetStrokes: null,
  },
  { createdBy: "fictional-coach", createdAt: 0 },
  null,
);

it("keeps a zero target and allows an unspecified due date", () => {
  expect(assignmentTermsSchema.parse(terms)).toEqual(terms);
  expect(
    assignmentTermsSchema.safeParse({ ...terms, requiredSessions: 51 }).success,
  ).toBe(false);
  expect(
    assignmentTermsSchema.safeParse({ ...terms, dueOn: "2026-11-30" }).success,
  ).toBe(false);
  expect(
    assignmentTermsSchema.safeParse({ ...terms, dueOn: "2026-12-01" }).success,
  ).toBe(true);
  expect(
    assignmentTermsSchema.safeParse({ ...terms, dueOn: "2026-12-32" }).success,
  ).toBe(false);
});

it("checks the original protocol and target separately from the number of required sessions", () => {
  expect(matchesAssignmentProtocol(terms, protocol)).toBe(true);
  expect(
    matchesAssignmentProtocol({ ...terms, targetSuccesses: 11 }, protocol),
  ).toBe(false);
  expect(
    matchesAssignmentProtocol({ ...terms, targetStrokes: 18 }, protocol),
  ).toBe(false);
  expect(
    matchesAssignmentProtocol({ ...terms, title: "Renamed" }, protocol),
  ).toBe(false);
  expect(
    drillAssignmentSchema.safeParse({
      ...terms,
      protocol,
      releaseNumber: 1,
      status: "active",
      schemaVersion: 1,
      createdAt: 0,
      updatedAt: 0,
      createdBy: "fictional-coach",
    }).success,
  ).toBe(true);
});

it("requires a unique, bounded set of recipients", () => {
  const sixty = Array.from(
    { length: 60 },
    (_, index) => "fictional-player-" + index,
  );
  expect(assignmentRecipientsSchema.safeParse(sixty).success).toBe(true);
  expect(
    assignmentRecipientsSchema.safeParse([...sixty, "another-player"]).success,
  ).toBe(false);
  expect(
    assignmentRecipientsSchema.safeParse(["player", "player"]).success,
  ).toBe(false);
  expect(assignmentRecipientsSchema.safeParse([]).success).toBe(false);
});
