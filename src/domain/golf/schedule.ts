import type { EventStatus } from "./event";

export function daysUntilRound(today: string, playedOn: string) {
  // Compare calendar dates on one fixed clock, including daylight saving changes.
  const midnight = (date: string) => Date.parse(date + "T00:00:00Z");
  return (midnight(playedOn) - midnight(today)) / 86_400_000;
}

export type ScheduleItem = {
  id: string;
  eventId: string;
  name: string;
  date: string | null;
  sequence: number | null;
  course: string | null;
  holes: 9 | 18 | null;
  status: EventStatus;
  players: { name: string; self: boolean }[];
  selected: boolean;
  scorecardId: string | null;
  finished: boolean;
};
export function scheduleOrder(a: ScheduleItem, b: ScheduleItem) {
  return (
    (a.date ?? "9999-99-99").localeCompare(b.date ?? "9999-99-99") ||
    a.name.localeCompare(b.name, "en-US") ||
    (a.sequence ?? 0) - (b.sequence ?? 0) ||
    a.id.localeCompare(b.id)
  );
}
export function scheduleGroups(items: ScheduleItem[], today: string) {
  const upcoming: ScheduleItem[] = [],
    past: ScheduleItem[] = [];
  for (const item of items) {
    if (
      item.status === "open" &&
      (!item.date || item.date >= today) &&
      !item.finished
    )
      upcoming.push(item);
    else past.push(item);
  }
  upcoming.sort(scheduleOrder);
  past.sort(
    (a, b) => (b.date ?? "").localeCompare(a.date ?? "") || scheduleOrder(a, b),
  );
  return {
    upcoming,
    past,
    next: upcoming.find((item) => item.selected && item.date),
  };
}
