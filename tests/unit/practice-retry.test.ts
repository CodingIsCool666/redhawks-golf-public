import { deleteApp, FirebaseError, initializeApp } from "firebase/app";
import {
  connectFirestoreEmulator,
  getDocFromServer,
  initializeFirestore,
  runTransaction,
  Timestamp,
} from "firebase/firestore";
import type { DocumentSnapshot } from "firebase/firestore";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { scoreOnlyDetail } from "../../src/domain/golf/round";
import { createPracticeRepository } from "../../src/infrastructure/firebase/practiceRepository";
import { fixtureSubmission } from "../fixtures/golf";

vi.mock("firebase/firestore", async (importOriginal) => {
  const original = await importOriginal<typeof import("firebase/firestore")>();
  return { ...original, getDocFromServer: vi.fn(), runTransaction: vi.fn() };
});

const app = initializeApp(
  { projectId: "demo-redhawks-golf" },
  "practice-retry",
);
const db = initializeFirestore(app, {});
connectFirestoreEmulator(db, "127.0.0.1", 8080);
const repository = createPracticeRepository(db, "demo-team");
const submitted = {
  ...fixtureSubmission(301, "fictional-player", 74),
  baseResultRevision: 1,
  baseDetailRevision: 1,
};
const failure = new FirebaseError("unavailable", "The response was lost.");

function storedRound(score: number, revision: number): DocumentSnapshot {
  const updated = Timestamp.fromMillis(1790000000000);
  // Only the fields read by the adapter are needed for the transport fixture.
  return {
    id: submitted.roundId,
    metadata: { hasPendingWrites: false },
    exists: () => true,
    data: () => ({
      schemaVersion: 1,
      recordState: "active",
      kind: "practice",
      playerId: submitted.playerId,
      seasonId: submitted.seasonId,
      playedOn: submitted.playedOn,
      courseSnapshot: submitted.courseSnapshot,
      detail: scoreOnlyDetail(score),
      detailRevision: revision,
      detailUpdatedAt: updated,
      detailUpdatedBy: submitted.playerId,
      result: {
        outcome: "completed",
        grossScore: score,
        source: "player",
        confirmedAt: null,
        confirmedBy: null,
        externalKey: null,
      },
      resultRevision: revision,
      resultUpdatedAt: updated,
      eventId: null,
      eventRoundId: null,
      eventSequence: null,
      groupAtPlay: null,
      lastCorrectionId: null,
      createdBy: submitted.playerId,
      createdAt: updated,
      updatedAt: updated,
    }),
  } as unknown as DocumentSnapshot;
}

beforeEach(() => {
  vi.mocked(runTransaction).mockReset();
  vi.mocked(runTransaction).mockRejectedValueOnce(failure);
  vi.mocked(getDocFromServer).mockReset();
});

afterAll(() => deleteApp(app));

it("preserves the retryable error when the server still has the original revisions", async () => {
  vi.mocked(getDocFromServer).mockResolvedValueOnce(storedRound(76, 1));
  await expect(
    repository.savePractice(submitted.playerId, submitted),
  ).rejects.toBe(failure);
});

it("acknowledges the exact committed score after a lost response", async () => {
  vi.mocked(getDocFromServer).mockResolvedValueOnce(storedRound(74, 2));
  await expect(
    repository.savePractice(submitted.playerId, submitted),
  ).resolves.toBeUndefined();
  expect(vi.mocked(runTransaction)).toHaveBeenCalledTimes(1);
  expect(vi.mocked(getDocFromServer)).toHaveBeenCalledWith(
    expect.objectContaining({
      path: `teams/demo-team/rounds/${submitted.roundId}`,
    }),
  );
});

it("requires review when another score occupies the expected revision", async () => {
  vi.mocked(getDocFromServer).mockResolvedValueOnce(storedRound(75, 2));
  await expect(
    repository.savePractice(submitted.playerId, submitted),
  ).rejects.toMatchObject({ code: "conflict" });
});
