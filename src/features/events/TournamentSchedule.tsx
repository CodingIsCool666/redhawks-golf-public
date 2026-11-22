import { useQuery } from "@tanstack/react-query";
import type {
  EventRepository,
  OfficialRoundRepository,
} from "../../application/golf/repositories";
import { loadSchedule } from "../../application/golf/schedule";
import { useTeamDate } from "../useTeamDate";
import { eventsKey } from "./eventQueryKeys";
import { ScheduleView } from "./ScheduleView";

export function TournamentSchedule({
  events,
  official,
  seasonId,
  uid,
  seasonName,
  timeZone,
  home = false,
  coach = false,
}: {
  events: EventRepository;
  official: OfficialRoundRepository;
  seasonId: string;
  uid: string;
  seasonName: string;
  timeZone: string;
  home?: boolean;
  coach?: boolean;
}) {
  const today = useTeamDate(timeZone);
  const schedule = useQuery({
    queryKey: [...eventsKey(uid), "schedule", seasonId, today, coach],
    queryFn: () => loadSchedule(events, official, seasonId, coach ? null : uid),
    // Home and Schedule share this season read. Refresh bypasses the timer.
    staleTime: coach ? 0 : 120_000,
    retry: false,
  });
  return (
    <ScheduleView
      coach={coach}
      home={home}
      today={today}
      seasonName={seasonName}
      items={schedule.data?.items ?? []}
      incomplete={schedule.data?.incomplete}
      state={
        schedule.isPaused
          ? "offline"
          : schedule.isError
            ? "error"
            : schedule.isPending
              ? "loading"
              : "ready"
      }
      refreshing={schedule.isFetching}
      refresh={() => void schedule.refetch()}
    />
  );
}
