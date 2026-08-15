import drillFixtures from "../../../scripts/fixtures/sample-drills.json" with { type: "json" };
import { drillProtocolSchema } from "../../domain/golf/drill";

export const samplePracticePath = "/preview/player/practice";
export const sampleLibraryPath = `${samplePracticePath}/library`;
export const sampleSessionsPath = `${samplePracticePath}/sessions`;
export const sampleDrillPath = (id: string) => `${sampleLibraryPath}/${id}`;

export const sampleDrills = drillFixtures.map(({ id, protocol }) => ({
  id,
  ...drillProtocolSchema.parse(protocol),
}));

const assignedDrill = sampleDrills.find(
  ({ id }) => id === "sample-up-and-down",
);
if (!assignedDrill) throw new Error("The sample assignment needs a drill.");

export const sampleAssignment = {
  protocol: assignedDrill,
  title: assignedDrill.title,
  requiredSessions: 3,
  dueOn: "2026-12-17",
  targetStrokes: assignedDrill.targetStrokes,
  targetSuccesses: assignedDrill.targetSuccesses,
};

export const sampleAssignmentPath = `${samplePracticePath}/assignments/${assignedDrill.id}`;

export const samplePracticeSessions = [
  { id: "winter-short-game-two", playedOn: "2026-12-04", strokes: 23 },
  { id: "winter-short-game-one", playedOn: "2026-11-27", strokes: 26 },
];
