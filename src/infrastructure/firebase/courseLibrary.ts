import {
  collection,
  doc,
  documentId,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  startAfter,
  where,
} from "firebase/firestore";
import type {
  DocumentReference,
  Firestore,
  QueryConstraint,
  Transaction,
} from "firebase/firestore";
import { GolfRepositoryError } from "../../application/golf/repositories";
import type {
  CourseCursor,
  CourseLibrary,
} from "../../application/golf/repositories";
import {
  copyCourseSnapshot,
  courseInputSchema,
  teeInputSchema,
} from "../../domain/golf/course";
import type { EventTeeSelection } from "../../domain/golf/event";
import { documentIdSchema, sameGolfPayload } from "../../domain/golf/values";
import { firestoreCourse, firestoreTee } from "./golfConverters";

const pageSize = 25;

export async function readActiveTeeSnapshot(
  transaction: Transaction,
  team: DocumentReference,
  selected: EventTeeSelection,
) {
  const [courseDoc, teeDoc] = await Promise.all([
    transaction.get(doc(team, "courses", selected.courseId)),
    transaction.get(doc(team, "tees", selected.teeId)),
  ]);
  const course = courseDoc.exists()
    ? firestoreCourse(courseDoc.id, courseDoc.data())
    : null;
  const tee = teeDoc.exists() ? firestoreTee(teeDoc.id, teeDoc.data()) : null;
  if (
    !course?.active ||
    !tee?.active ||
    tee.courseId !== course.id ||
    !tee.segments[selected.segmentKey]
  ) {
    throw new GolfRepositoryError(
      "ineligible",
      "Choose an active course, tee and set of holes.",
    );
  }
  if (tee.version !== selected.teeVersion) {
    throw new GolfRepositoryError(
      "conflict",
      "This tee changed. Reload the course choices before saving.",
    );
  }
  return copyCourseSnapshot(course, tee, selected.segmentKey);
}

export function createCourseLibrary(
  db: Firestore,
  teamId: string,
): CourseLibrary {
  const team = doc(db, "teams", documentIdSchema.parse(teamId));

  async function list<T>(
    collectionName: string,
    labelField: "name" | "label",
    constraints: QueryConstraint[],
    cursor: CourseCursor | null,
    decode: (id: string, data: unknown) => T,
  ) {
    const first = query(
      collection(team, collectionName),
      ...constraints,
      orderBy(labelField),
      orderBy(documentId()),
      limit(pageSize),
    );
    const page = await getDocsFromServer(
      cursor ? query(first, startAfter(cursor.label, cursor.id)) : first,
    );
    const records: T[] = [];
    let invalidCount = 0;
    for (const snapshot of page.docs) {
      try {
        records.push(decode(snapshot.id, snapshot.data()));
      } catch {
        invalidCount += 1;
      }
    }
    const last = page.docs.at(-1);
    const nextLabel: unknown = last?.get(labelField);
    return {
      records,
      invalidCount,
      nextCursor:
        page.size === pageSize && last && typeof nextLabel === "string"
          ? { label: nextLabel, id: last.id }
          : null,
    };
  }

  return {
    listCourses: (visibility, cursor) =>
      list(
        "courses",
        "name",
        visibility === "active" ? [where("active", "==", true)] : [],
        cursor,
        firestoreCourse,
      ),
    listTees: (courseId, visibility, cursor) =>
      list(
        "tees",
        "label",
        [
          where("courseId", "==", documentIdSchema.parse(courseId)),
          ...(visibility === "active" ? [where("active", "==", true)] : []),
        ],
        cursor,
        firestoreTee,
      ),
    async saveCourse(uid, id, values, baseUpdatedAt) {
      const input = courseInputSchema.parse(values);
      const ref = doc(team, "courses", documentIdSchema.parse(id));
      await runTransaction(db, async (transaction) => {
        const current = await transaction.get(ref);
        if (current.exists()) {
          const course = firestoreCourse(id, current.data());
          if (
            sameGolfPayload(
              courseInputSchema.parse({
                name: course.name,
                active: course.active,
              }),
              input,
            )
          )
            return;
          if (course.updatedAt !== baseUpdatedAt)
            throw new GolfRepositoryError(
              "conflict",
              "This course changed. Reload it to continue.",
            );
          transaction.update(ref, { ...input, updatedAt: serverTimestamp() });
        } else {
          if (baseUpdatedAt !== null)
            throw new GolfRepositoryError(
              "conflict",
              "This course is unavailable.",
            );
          transaction.set(ref, {
            ...input,
            schemaVersion: 1,
            createdBy: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });
    },
    async saveTee(uid, id, values, baseVersion) {
      const input = teeInputSchema.parse(values);
      const ref = doc(team, "tees", documentIdSchema.parse(id));
      await runTransaction(db, async (transaction) => {
        const current = await transaction.get(ref);
        if (current.exists()) {
          const tee = firestoreTee(id, current.data());
          const previous = {
            courseId: tee.courseId,
            label: tee.label,
            active: tee.active,
            ratingCategory: tee.ratingCategory,
            segments: tee.segments,
          };
          if (sameGolfPayload(previous, input)) return;
          if (baseVersion !== tee.version || tee.courseId !== input.courseId)
            throw new GolfRepositoryError(
              "conflict",
              "This tee changed. Reload it to continue.",
            );
          transaction.update(ref, {
            ...input,
            version: tee.version + 1,
            updatedAt: serverTimestamp(),
          });
        } else {
          if (baseVersion !== null)
            throw new GolfRepositoryError(
              "conflict",
              "This tee is unavailable.",
            );
          transaction.set(ref, {
            ...input,
            version: 1,
            schemaVersion: 1,
            createdBy: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });
    },
  };
}
