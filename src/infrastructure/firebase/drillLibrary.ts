import {
  doc,
  getDocFromServer,
  runTransaction,
  serverTimestamp,
} from "firebase/firestore";
import type { Firestore } from "firebase/firestore";
import type { DrillLibrary } from "../../application/golf/drills";
import {
  DrillConflict,
  drillProtocolSchema,
  drillSchema,
  drillVersionSchema,
  versionDrill,
} from "../../domain/golf/drill";
import { documentIdSchema, sameGolfPayload } from "../../domain/golf/values";
import { timestampFields } from "./timestamps";

function decodeDrill(raw: unknown) {
  return drillSchema.parse(timestampFields(raw, ["createdAt", "updatedAt"]));
}

function decodeVersion(raw: unknown) {
  return drillVersionSchema.parse(timestampFields(raw, ["createdAt"]));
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

  return {
    getVersion,
    async getDrill(id) {
      const snapshot = await getDocFromServer(drillRef(id));
      if (snapshot.metadata.hasPendingWrites) throw new DrillConflict();
      return snapshot.exists() ? decodeDrill(snapshot.data()) : null;
    },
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
            current?.currentVersionId !== versionId ||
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
  };
}
