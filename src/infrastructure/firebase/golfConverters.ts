import { z } from "zod";
import { GolfRepositoryError } from "../../application/golf/repositories";
import { courseSchema, teeSchema } from "../../domain/golf/course";
import {
  correctionId,
  officialCorrectionSchema,
} from "../../domain/golf/correction";
import {
  eventRoundEntriesSchema,
  eventRoundSchema,
  eventSchema,
} from "../../domain/golf/event";
import { decodeRound } from "../../domain/golf/round";
import type { PracticeDetail } from "../../domain/golf/round";
import {
  documentIdSchema,
  eventIdSchema,
  holeKey,
  holeNumberSchema,
} from "../../domain/golf/values";
import { timestampFields } from "./timestamps";

const auditTimes = ["createdAt", "updatedAt"];
const detailRecord = z.record(z.string(), z.unknown());
const storedShortGame = z.string().max(325);
const storedObservations = z
  .array(z.union([z.null(), z.tuple([z.unknown(), z.unknown(), z.unknown()])]))
  .max(18);
const playedHoles = z.looseObject({
  holeNumbers: z.array(holeNumberSchema).max(18),
});

export function firestoreScorecard(
  detail: PracticeDetail,
  holeNumbers: readonly number[],
) {
  const card = detail.shortGame;
  if (!card) return detail;
  const slots = holeNumbers.map((hole) => {
    const observation = card[holeKey(hole)];
    return observation
      ? [
          observation.upAndDown,
          observation.proximityFeet,
          observation.strokesInside160,
        ]
      : null;
  });
  return { ...detail, shortGame: JSON.stringify(slots) };
}

function decodeFirestoreScorecard(raw: unknown, snapshot: unknown) {
  const detail = detailRecord.safeParse(raw);
  if (!detail.success || !Object.hasOwn(detail.data, "shortGame")) return raw;
  const stored = storedShortGame.safeParse(detail.data.shortGame);
  const played = playedHoles.safeParse(snapshot);
  if (!stored.success || !played.success) return null;
  try {
    const slots = storedObservations.parse(JSON.parse(stored.data));
    const holes = played.data.holeNumbers;
    if (slots.length !== holes.length || JSON.stringify(slots) !== stored.data)
      return null;
    const shortGame = Object.fromEntries(
      holes.flatMap((hole, index) => {
        const slot = slots[index];
        if (!slot) return [];
        const [upAndDown, proximityFeet, strokesInside160] = slot;
        return [
          [holeKey(hole), { upAndDown, proximityFeet, strokesInside160 }],
        ];
      }),
    );
    return { ...detail.data, shortGame };
  } catch {
    // The round decoder quarantines this detail while preserving any official score.
    return null;
  }
}

export function firestoreCourse(id: string, data: unknown) {
  return {
    ...courseSchema.parse(timestampFields(data, auditTimes)),
    id: documentIdSchema.parse(id),
  };
}

export function firestoreTee(id: string, data: unknown) {
  return {
    ...teeSchema.parse(timestampFields(data, auditTimes)),
    id: documentIdSchema.parse(id),
  };
}

export function firestoreEvent(id: string, data: unknown) {
  return {
    ...eventSchema.parse(timestampFields(data, auditTimes)),
    id: eventIdSchema.parse(id),
  };
}

export function firestoreEventRound(id: string, data: unknown) {
  return {
    ...eventRoundSchema.parse(
      timestampFields(data, [...auditTimes, "setupLockedAt"]),
    ),
    id: eventIdSchema.parse(id),
  };
}

export function firestoreEventEntries(data: unknown) {
  return eventRoundEntriesSchema.parse(
    timestampFields(data, [...auditTimes, "confirmedAt"]),
  );
}

export function firestoreRound(id: string, data: unknown) {
  const mapped = timestampFields(data, [
    ...auditTimes,
    "resultUpdatedAt",
    "deletedAt",
  ]);
  if (!mapped)
    throw new GolfRepositoryError(
      "invalid-record",
      "Round audit fields are invalid.",
    );
  if (mapped.recordState === "deleted") return decodeRound(id, mapped);
  const result = timestampFields(mapped.result, ["confirmedAt"]);
  // A malformed supplemental timestamp cannot hide a valid official result.
  const supplemental = timestampFields(
    { detailUpdatedAt: mapped.detailUpdatedAt },
    ["detailUpdatedAt"],
  );
  return decodeRound(id, {
    ...mapped,
    result,
    detail: decodeFirestoreScorecard(mapped.detail, mapped.courseSnapshot),
    detailUpdatedAt: supplemental?.detailUpdatedAt,
  });
}

export function firestoreCorrection(
  id: string,
  roundId: string,
  data: unknown,
) {
  const mapped = timestampFields(data, [...auditTimes, "correctedAt"]);
  const correction = officialCorrectionSchema.parse(
    mapped && {
      ...mapped,
      oldResult: timestampFields(mapped.oldResult, ["confirmedAt"]),
      newResult: timestampFields(mapped.newResult, ["confirmedAt"]),
    },
  );
  if (
    correction.roundId !== roundId ||
    correctionId(correction.resultRevision) !== id
  ) {
    throw new GolfRepositoryError(
      "invalid-record",
      "The correction could not be matched to this round.",
    );
  }
  return { ...correction, id };
}
