import { FirebaseError } from "firebase/app";
import {
  collection,
  doc,
  documentId,
  getDocFromServer,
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
  Firestore,
  Query,
  QueryDocumentSnapshot,
} from "firebase/firestore";
import type { DrillCursor, DrillLibrary } from "../../application/golf/drills";
import { ZodError } from "zod";
import {
  DrillConflict,
  drillProtocolSchema,
  drillSchema,
  drillVersionSchema,
  versionDrill,
} from "../../domain/golf/drill";
import { documentIdSchema, sameGolfPayload } from "../../domain/golf/values";
import { timestampFields } from "./timestamps";

const pageSize = 25;

function decodeDrill(raw: unknown) {
  return drillSchema.parse(timestampFields(raw, ["createdAt", "updatedAt"]));
}

function decodeVersion(raw: unknown) {
  return drillVersionSchema.parse(timestampFields(raw, ["createdAt"]));
}

async function readPage<T, Value extends string | number>(
  source: Query,
  cursor: DrillCursor<Value> | null,
  decode: (raw: unknown) => T,
  cursorValue: (last: QueryDocumentSnapshot) => Value | null,
) {
  const page = await getDocsFromServer(
    cursor ? query(source, startAfter(cursor.value, cursor.id)) : source,
  );
  if (page.metadata.hasPendingWrites) throw new DrillConflict();

  const records: (T & { id: string })[] = [];
  let invalidCount = 0;
  for (const snapshot of page.docs) {
    try {
      const id = documentIdSchema.parse(snapshot.id);
      records.push({ ...decode(snapshot.data()), id });
    } catch (error) {
      if (!(error instanceof ZodError)) throw error;
      invalidCount += 1;
    }
  }
  const last = page.docs.at(-1);
  const next = last ? cursorValue(last) : null;
  return {
    records,
    invalidCount,
    nextCursor:
      page.size === pageSize && last && next !== null
        ? { value: next, id: last.id }
        : null,
  };
}

export function createDrillLibrary(
  db: Firestore,
  teamId: string,
): DrillLibrary {
  const team = doc(db, "teams", documentIdSchema.parse(teamId));
  const drillRef = (id: string) =>
    doc(team, "drills", documentIdSchema.parse(id));
  const versionRef = (id: string) =>
    doc(team, "drillVersions", documentIdSchema.parse(id));

  async function getVersion(id: string) {
    const snapshot = await getDocFromServer(versionRef(id));
    if (snapshot.metadata.hasPendingWrites) throw new DrillConflict();
    return snapshot.exists() ? decodeVersion(snapshot.data()) : null;
  }

  async function getDrill(id: string) {
    const snapshot = await getDocFromServer(drillRef(id));
    if (snapshot.metadata.hasPendingWrites) throw new DrillConflict();
    return snapshot.exists() ? decodeDrill(snapshot.data()) : null;
  }

  return {
    getVersion,
    getDrill,
    async getAvailableDrill(id) {
      try {
        const drill = await getDrill(id);
        return drill?.active ? drill : null;
      } catch (failure) {
        if (
          failure instanceof FirebaseError &&
          failure.code === "permission-denied"
        )
          return null;
        throw failure;
      }
    },
    listDrills: (visibility, cursor) =>
      readPage(
        query(
          collection(team, "drills"),
          ...(visibility === "active" ? [where("active", "==", true)] : []),
          orderBy("title"),
          orderBy(documentId()),
          limit(pageSize),
        ),
        cursor,
        decodeDrill,
        (last) => {
          const title: unknown = last.get("title");
          return typeof title === "string" ? title : null;
        },
      ),
    listVersions: (id, cursor) =>
      readPage(
        query(
          collection(team, "drillVersions"),
          where("drillId", "==", documentIdSchema.parse(id)),
          orderBy("versionNumber", "desc"),
          orderBy(documentId(), "desc"),
          limit(pageSize),
        ),
        cursor,
        decodeVersion,
        (last) => {
          const number: unknown = last.get("versionNumber");
          return typeof number === "number" ? number : null;
        },
      ),
    async saveVersion({
      uid,
      drillId,
      versionId,
      expectedVersionId,
      protocol,
    }) {
      const input = drillProtocolSchema.parse(protocol);
      const rootRef = drillRef(drillId);
      const nextRef = versionRef(versionId);
      await runTransaction(db, async (transaction) => {
        const [root, existing] = await Promise.all([
          transaction.get(rootRef),
          transaction.get(nextRef),
        ]);
        const current = root.exists() ? decodeDrill(root.data()) : null;
        if (existing.exists()) {
          const saved = decodeVersion(existing.data());
          if (
            !current ||
            saved.drillId !== drillId ||
            saved.createdBy !== uid ||
            !sameGolfPayload(saved, { ...saved, ...input })
          )
            throw new DrillConflict();
          return;
        }
        if (
          (current?.currentVersionId ?? null) !== expectedVersionId ||
          current?.active === false
        )
          throw new DrillConflict();

        const previous = current
          ? decodeVersion(
              (
                await transaction.get(versionRef(current.currentVersionId))
              ).data(),
            )
          : null;
        const next = versionDrill(
          drillId,
          input,
          { createdBy: uid, createdAt: Date.now() },
          previous,
        );
        const updated = {
          title: next.title,
          category: next.category,
          currentVersionId: versionId,
          updatedAt: serverTimestamp(),
        };
        transaction.set(nextRef, { ...next, createdAt: serverTimestamp() });
        if (current) transaction.update(rootRef, updated);
        else
          transaction.set(rootRef, {
            ...updated,
            schemaVersion: 1,
            active: true,
            createdBy: uid,
            createdAt: serverTimestamp(),
          });
      });
      const saved = await getVersion(versionId);
      if (
        !saved ||
        saved.drillId !== drillId ||
        saved.createdBy !== uid ||
        !sameGolfPayload(saved, { ...saved, ...input })
      )
        throw new DrillConflict();
      return saved;
    },
    async archiveDrill(id, expectedVersionId) {
      const ref = drillRef(id);
      documentIdSchema.parse(expectedVersionId);
      await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(ref);
        const current = snapshot.exists() ? decodeDrill(snapshot.data()) : null;
        if (!current || current.currentVersionId !== expectedVersionId)
          throw new DrillConflict();
        if (!current.active) return;
        transaction.update(ref, {
          active: false,
          updatedAt: serverTimestamp(),
        });
      });
    },
  };
}
