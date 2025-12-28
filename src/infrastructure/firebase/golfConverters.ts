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
import { documentIdSchema, eventIdSchema } from "../../domain/golf/values";
import { timestampFields } from "./timestamps";

const auditTimes = ["createdAt", "updatedAt"];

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
