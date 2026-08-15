import type { IdentityRepository } from "../../application/identity/repository";
import { GolfRepositoryError } from "../../application/golf/repositories";
import type {
  AssignmentStatus,
  AssignmentTerms,
} from "../../domain/golf/drillAssignment";
import type { DrillVersion } from "../../domain/golf/drill";
import type { RosterEntry } from "../../domain/identity/schemas";

export const assignmentStatusLabels: Record<AssignmentStatus, string> = {
  active: "Active",
  closed: "Closed",
  cancelled: "Cancelled",
};

const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

export function assignmentDate(date: string) {
  return dateFormat.format(new Date(date + "T00:00:00Z"));
}

export function formatDrillTarget(
  terms: Pick<AssignmentTerms, "targetSuccesses" | "targetStrokes">,
  protocol: Pick<DrillVersion, "attemptsRequired">,
) {
  if (terms.targetSuccesses !== null)
    return `${terms.targetSuccesses} of ${protocol.attemptsRequired}`;
  if (terms.targetStrokes !== null)
    return `${terms.targetStrokes} strokes or fewer`;
  return "No target";
}

export function assignmentWriteError(error: unknown) {
  return error instanceof GolfRepositoryError
    ? error.message
    : "The change couldn’t be confirmed. Check your connection and try again.";
}

export async function readAssignmentRoster(identity: IdentityRepository) {
  const entries: RosterEntry[] = [];
  let cursor: string | null = null;
  do {
    const page = await identity.listRoster(cursor);
    if (
      cursor !== null &&
      page.nextCursor !== null &&
      page.nextCursor <= cursor
    )
      throw new GolfRepositoryError(
        "conflict",
        "The roster changed while loading. Try again.",
      );
    entries.push(...page.entries);
    cursor = page.nextCursor;
  } while (cursor !== null);
  return entries.sort(
    (a, b) =>
      a.displayName.localeCompare(b.displayName, "en") ||
      a.uid.localeCompare(b.uid, "en"),
  );
}
