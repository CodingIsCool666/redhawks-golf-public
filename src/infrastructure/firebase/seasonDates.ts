import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from "firebase/firestore";
import type {
  DocumentReference,
  QueryFieldFilterConstraint,
} from "firebase/firestore";
import { z } from "zod";
import {
  SeasonChangeError,
  type IdentityRepository,
} from "../../application/identity/repository";
import {
  seasonInputSchema,
  seasonSchema,
  teamSchema,
} from "../../domain/identity/schemas";
import { documentIdSchema } from "../../domain/golf/values";
import { readIdentity } from "./identityConverters";

type Edit = Parameters<IdentityRepository["editSeasonDates"]>[0];

async function checkActivity(
  team: DocumentReference,
  { id, expected, startsOn, endsOn }: Edit,
) {
  const checks: Promise<void>[] = [];
  const check = (
    name: string,
    field: string,
    filters: QueryFieldFilterConstraint[] = [],
  ) => {
    for (const side of ["<", ">"] as const) {
      if (
        side === "<" ? startsOn <= expected.startsOn : endsOn >= expected.endsOn
      )
        continue;
      const date = side === "<" ? startsOn : endsOn;
      // An optional due date cannot precede the assignment's start.
      if (field === "dueOn" && side === "<") continue;
      const q = query(
        collection(team, name),
        where("seasonId", "==", id),
        ...filters,
        where(field, side, date),
        orderBy(field, name === "rounds" ? "desc" : "asc"),
        limit(1),
      );
      checks.push(
        getDocsFromServer(q).then((page) => {
          if (!page.empty) throw new SeasonChangeError("activity");
        }),
      );
    }
  };
  const active = where("recordState", "==", "active");
  for (const kind of ["practice", "tournament", "qualifier"])
    check("rounds", "playedOn", [active, where("kind", "==", kind)]);
  check("eventRounds", "playedOn");
  check("drillResults", "performedOn", [active]);
  check("assignments", "startsOn");
  check("assignments", "dueOn");
  if (!checks.length) return;
  const [pending] = await Promise.all([
    getDocFromServer(doc(team, "practiceAssignmentState", "preparation")),
    ...checks,
  ]);
  if (pending.exists()) {
    const { terms } = z
      .object({
        terms: z.object({
          seasonId: documentIdSchema,
          startsOn: z.iso.date(),
          dueOn: z.iso.date().nullable(),
        }),
      })
      .parse(pending.data());
    if (
      terms.seasonId === id &&
      (terms.startsOn < startsOn || (terms.dueOn ?? terms.startsOn) > endsOn)
    )
      throw new SeasonChangeError("activity");
  }
}

export async function editSeasonDates(
  team: DocumentReference,
  list: IdentityRepository["listSeasons"],
  input: Edit,
) {
  const id = documentIdSchema.parse(input.id);
  const { expected } = input;
  const { startsOn, endsOn } = seasonInputSchema.parse({
    name: expected.name,
    startsOn: input.startsOn,
    endsOn: input.endsOn,
  });
  const seasons = await list();
  if (
    seasons.some(
      (entry) =>
        entry.id !== id &&
        startsOn <= entry.season.endsOn &&
        endsOn >= entry.season.startsOn,
    )
  )
    throw new SeasonChangeError("overlap");
  await checkActivity(team, input);
  const ref = doc(team, "seasons", id);
  await runTransaction(team.firestore, async (tx) => {
    const [parent, snapshot] = await Promise.all([tx.get(team), tx.get(ref)]);
    const current = readIdentity(snapshot, seasonSchema);
    if (
      readIdentity(parent, teamSchema)?.activeSeasonId !== id ||
      current?.status !== "active"
    )
      throw new SeasonChangeError("conflict");
    if (current.startsOn === startsOn && current.endsOn === endsOn) return;
    if (
      current.updatedAt !== expected.updatedAt ||
      current.startsOn !== expected.startsOn ||
      current.endsOn !== expected.endsOn
    )
      throw new SeasonChangeError("conflict");
    tx.update(ref, { startsOn, endsOn, updatedAt: serverTimestamp() });
  });
}
