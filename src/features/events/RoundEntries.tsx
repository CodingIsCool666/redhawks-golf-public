import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type {
  CourseLibrary,
  EventRepository,
  OfficialRoundRepository,
} from "../../application/golf/repositories";
import { demoTeamId } from "../../application/identity/repository";
import type { IdentityRepository } from "../../application/identity/repository";
import { maxEventEntries, summarizeEventSlots } from "../../domain/golf/event";
import type {
  EventRoundEntries,
  GolfEvent,
  GolfEventRound,
  TournamentLineup,
} from "../../domain/golf/event";
import type { OfficialRound } from "../../domain/golf/round";
import { eventIdSchema, sameGolfPayload } from "../../domain/golf/values";
import { officialRoundKey } from "../practice/practiceQueryKeys";
import { GolfDate } from "../practice/ScorecardSummary";
import { CoachCorrection } from "./CoachCorrection";
import { CoachResultsForm } from "./CoachResultsForm";
import { eventPath, eventsPath } from "./eventPaths";
import { eventsKey, upcomingRoundsKey } from "./eventQueryKeys";
import { TeeDescription } from "./EventForms";
import { roundWriteMessage, saveRoundRows } from "./roundWrites";
import "./roundEntries.css";

type EntryServices = {
  uid: string;
  events: EventRepository;
  identity: IdentityRepository;
};
type ResultServices = {
  official: OfficialRoundRepository;
  courses: CourseLibrary;
  today: string;
};

const groupNames = { varsity: "Varsity", jv: "JV", unassigned: "Unassigned" };
const outcomeLabels = {
  pending: "Result pending",
  completed: "Score confirmed",
  dns: "Did not start",
  wd: "Withdrawn",
  dq: "Disqualified",
  cancelled: "Cancelled",
};

function EntriesLoadError({
  message,
  retry,
}: {
  message: string;
  retry: () => void;
}) {
  return (
    <div className="event-empty" role="alert">
      <p>{message}</p>
      <button type="button" className="text-link" onClick={retry}>
        Try again
      </button>
    </div>
  );
}

export function RoundEntries({
  uid,
  events,
  identity,
  official,
  courses,
  activeSeasonId,
  today,
}: EntryServices &
  ResultServices & {
    activeSeasonId: string | null;
  }) {
  const params = useParams();
  const eventId = eventIdSchema.safeParse(params.eventId).data;
  const roundId = eventIdSchema.safeParse(params.roundId).data;
  const scope = eventsKey(uid);
  const event = useQuery({
    queryKey: [...scope, "detail", eventId],
    queryFn: () => events.getEvent(eventIdSchema.parse(eventId)),
    enabled: eventId !== undefined && roundId !== undefined,
  });
  const round = useQuery({
    queryKey: [...scope, "setup", roundId],
    queryFn: () => events.getRound(eventIdSchema.parse(roundId)),
    enabled: eventId !== undefined && roundId !== undefined,
    refetchOnMount: "always",
  });
  const ready = Boolean(
    event.data &&
    round.data &&
    round.data.eventId === event.data.id &&
    round.data.seasonId === event.data.seasonId,
  );
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (ready) heading.current?.focus();
  }, [ready, roundId]);

  return (
    <div className="round-entries-workspace">
      <Link
        className="back-link event-back"
        to={eventId ? eventPath(eventId) : eventsPath}
      >
        <ArrowLeft size={17} aria-hidden="true" />{" "}
        {event.data?.name ?? "Back to event"}
      </Link>
      {eventId && roundId && (event.isPending || round.isPending) ? (
        <p className="event-empty" role="status">
          Loading round setup…
        </p>
      ) : event.isError || round.isError ? (
        <EntriesLoadError
          message="The round setup couldn’t be loaded."
          retry={() => {
            void event.refetch();
            void round.refetch();
          }}
        />
      ) : ready && event.data && round.data ? (
        <>
          <header className="event-heading entry-page-heading">
            <div>
              <h1 className="event-title" ref={heading} tabIndex={-1}>
                Round {round.data.sequence} entries
              </h1>
              <div className="entry-page-details">
                <GolfDate value={round.data.playedOn} />
                <TeeDescription snapshot={round.data.courseSnapshot} />
              </div>
            </div>
            {round.data.setupLockedAt !== null && (
              <span className="entry-lock-label">
                <LockKeyhole size={15} aria-hidden="true" /> Setup locked
              </span>
            )}
          </header>
          <EntryWorkspace
            key={round.data.id}
            uid={uid}
            events={events}
            identity={identity}
            official={official}
            courses={courses}
            today={today}
            event={event.data}
            round={round.data}
            share={
              activeSeasonId === round.data.seasonId &&
              event.data.type === "tournament"
            }
            editable={
              activeSeasonId === round.data.seasonId &&
              event.data.status === "open" &&
              round.data.status === "open"
            }
            refreshingSetup={round.isFetching}
            refreshSetup={() => void round.refetch()}
          />
        </>
      ) : (
        <h1 className="event-title">Round unavailable</h1>
      )}
    </div>
  );
}

function EntryWorkspace({
  share,
  uid,
  events,
  identity,
  official,
  courses,
  today,
  event,
  round,
  editable,
  refreshingSetup,
  refreshSetup,
}: EntryServices &
  ResultServices & {
    event: GolfEvent;
    share: boolean;
    round: GolfEventRound;
    editable: boolean;
    refreshingSetup: boolean;
    refreshSetup: () => void;
  }) {
  const entries = useQuery({
    queryKey: [...eventsKey(uid), "entries", round.id],
    queryFn: () => events.getRoundEntries(round.id),
    refetchOnMount: "always",
  });
  const lineupKey = [
    ...eventsKey(uid),
    "lineup",
    round.id,
    round.setupLockedAt,
  ];
  const client = useQueryClient();
  const lineup = useQuery({
    queryKey: lineupKey,
    queryFn: () => events.getLineup(round.id),
    enabled: share,
    refetchOnMount: "always",
  });
  const posting = useMutation({
    mutationFn: (ids: string[]) =>
      events.postLineup(
        round.id,
        ids,
        round.updatedAt,
        lineup.data?.updatedAt ?? null,
      ),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: lineupKey });
    },
  });
  if (entries.isPending || (share && lineup.isPending))
    return (
      <p className="event-empty" role="status">
        Loading entrants…
      </p>
    );
  if (share && lineup.isError)
    return (
      <EntriesLoadError
        message="The team lineup couldn’t be checked."
        retry={() => void lineup.refetch()}
      />
    );
  if (entries.isError)
    return (
      <EntriesLoadError
        message="The entrant list couldn’t be loaded."
        retry={() => void entries.refetch()}
      />
    );
  if ((entries.data?.confirmedAt ?? null) !== round.setupLockedAt) {
    if (refreshingSetup || entries.isFetching) {
      return (
        <p className="event-empty" role="status">
          Checking the round lock…
        </p>
      );
    }
    return (
      <EntriesLoadError
        message="The saved entrant list and round lock don’t match."
        retry={() => {
          refreshSetup();
          void entries.refetch();
        }}
      />
    );
  }
  if (entries.data) {
    return (
      <>
        {share && (
          <div className="lineup-notice">
            {lineup.data ? (
              <p role="status">Confirmed lineup posted to the team schedule.</p>
            ) : (
              <>
                <p>This round was locked before its lineup was shared.</p>
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={posting.isPending}
                  onClick={() => {
                    if (entries.data)
                      posting.mutate(entries.data.expectedPlayerIds);
                  }}
                >
                  Post confirmed lineup
                </button>
                {posting.isError && (
                  <p role="alert">
                    Couldn’t post this lineup. Check the roster and try again.
                  </p>
                )}
              </>
            )}
          </div>
        )}
        <SlotGrid
          entries={entries.data}
          uid={uid}
          events={events}
          identity={identity}
          official={official}
          courses={courses}
          today={today}
          event={event}
          round={round}
          editable={editable}
        />
      </>
    );
  }
  if (!editable)
    return (
      <p className="event-empty">
        No entrants were confirmed for this round. Entry changes require an open
        round in the active season.
      </p>
    );
  return (
    <SelectEntrants
      key={lineup.data?.updatedAt ?? "new"}
      lineup={share ? lineup.data : undefined}
      post={(ids) => posting.mutate(ids)}
      posting={posting.isPending}
      postFailed={posting.isError}
      posted={posting.isSuccess}
      uid={uid}
      events={events}
      identity={identity}
      round={round}
    />
  );
}

function SelectEntrants({
  lineup,
  post,
  posting,
  postFailed,
  posted,
  uid,
  events,
  identity,
  round,
}: EntryServices & {
  round: GolfEventRound;
  lineup?: TournamentLineup | null;
  post: (ids: string[]) => void;
  posting: boolean;
  postFailed: boolean;
  posted: boolean;
}) {
  const client = useQueryClient();
  const roster = useInfiniteQuery({
    queryKey: ["identity", demoTeamId, uid, "roster"],
    queryFn: ({ pageParam }) => identity.listRoster(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    () => new Set(lineup?.playerIds),
  );
  const [reviewing, setReviewing] = useState(false);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const selectHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (reviewing) reviewHeading.current?.focus();
  }, [reviewing]);

  const players = (roster.data?.pages.flatMap((page) => page.entries) ?? [])
    .filter((player) => player.active)
    .sort(
      (a, b) =>
        a.displayName.localeCompare(b.displayName, "en-US") ||
        a.uid.localeCompare(b.uid, "en-US"),
    );
  const chosen = players.filter((player) => selected.has(player.uid));
  const changed = !sameGolfPayload(
    [...selected].sort(),
    lineup?.playerIds ?? [],
  );
  const missing = selected.size !== chosen.length;
  const [withdraw, setWithdraw] = useState(false);
  const savedSetup = useMutation({
    mutationFn: () => events.getConfirmedRoundSetup(round.id),
    onSuccess: async (saved) => {
      const scope = eventsKey(uid);
      const roundKey = [...scope, "setup", round.id];
      const entriesKey = [...scope, "entries", round.id];
      await Promise.all([
        client.cancelQueries({ queryKey: roundKey, exact: true }),
        client.cancelQueries({ queryKey: entriesKey, exact: true }),
      ]);
      client.setQueryData(roundKey, saved.round);
      client.setQueryData(entriesKey, saved.entries);
      void client.invalidateQueries({
        queryKey: [...scope, "rounds", round.eventId],
        exact: true,
        refetchType: "none",
      });
    },
  });
  const mutation = useMutation({
    mutationFn: () =>
      events.confirmRoundEntries(
        uid,
        round.id,
        [...selected],
        round.updatedAt,
        lineup?.updatedAt,
      ),
    onSuccess: () => savedSetup.mutate(),
  });
  if (mutation.isSuccess) {
    if (savedSetup.isError)
      return (
        <EntriesLoadError
          message="Entrants confirmed. The saved setup couldn’t be loaded."
          retry={() => savedSetup.mutate()}
        />
      );
    return (
      <p className="event-empty" role="status">
        Entrants confirmed. Loading saved setup…
      </p>
    );
  }
  if (roster.isPending)
    return (
      <p className="event-empty" role="status">
        Loading the roster…
      </p>
    );
  if (roster.isError && !roster.isFetchNextPageError) {
    return (
      <EntriesLoadError
        message="The roster couldn’t be loaded."
        retry={() => void roster.refetch()}
      />
    );
  }
  if (!players.length && !roster.hasNextPage && !reviewing) {
    return (
      <div className="event-empty">
        <h2>No active players</h2>
        <p>
          Approve players in{" "}
          <Link className="text-link" to="/coach/members">
            Team access
          </Link>{" "}
          before selecting entrants.
        </p>
      </div>
    );
  }

  return (
    <section aria-labelledby="select-entrants-heading">
      <h2
        id="select-entrants-heading"
        className="event-section-title"
        ref={selectHeading}
        tabIndex={-1}
      >
        {lineup === undefined ? "Select entrants" : "Tournament lineup"}
      </h2>
      {lineup !== undefined && !reviewing && (
        <div className="lineup-notice">
          {lineup ? (
            <p>
              <strong>On the team schedule</strong>
              <br />
              {lineup.displayNames.join(", ")}
            </p>
          ) : (
            <p>
              Choose players to share their names on the team schedule. You can
              change the lineup until you lock entries.
            </p>
          )}
          {lineup &&
            (withdraw ? (
              <div className="event-actions">
                <button
                  className="button button-secondary"
                  disabled={posting}
                  onClick={() => post([])}
                >
                  Confirm withdrawal
                </button>
                <button
                  className="text-link"
                  disabled={posting}
                  onClick={() => setWithdraw(false)}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                className="text-link"
                disabled={posting}
                onClick={() => setWithdraw(true)}
              >
                Withdraw lineup
              </button>
            ))}
          {posted && !changed && (
            <p role="status">
              {lineup ? "Lineup posted." : "Lineup withdrawn."}
            </p>
          )}
          {postFailed && (
            <p role="alert">
              Couldn’t save. Reload to check for changes before trying again.
            </p>
          )}
          {missing && (
            <p role="status">
              {roster.hasNextPage
                ? "Load more players below to check the whole lineup."
                : "A selected player is no longer active."}
              {!roster.hasNextPage && (
                <button
                  className="text-link"
                  onClick={() =>
                    setSelected(new Set(chosen.map((player) => player.uid)))
                  }
                >
                  Remove inactive selections
                </button>
              )}
            </p>
          )}
        </div>
      )}
      {reviewing ? (
        <div className="event-form-panel entry-confirm-panel">
          <h3 ref={reviewHeading} tabIndex={-1}>
            Confirm entrants and lock setup
          </h3>
          <p className="event-hint">
            Confirm when your list is final. This locks the entrants, round
            date, tee and round number.
            {lineup !== undefined &&
              " This also posts the final lineup to the team schedule."}
          </p>
          <ul className="entry-review-list">
            {chosen.map((player) => (
              <li key={player.uid}>{player.displayName}</li>
            ))}
          </ul>
          {chosen.length !== selected.size && (
            <p className="identity-error" role="alert">
              Some selected players are no longer active. Review the roster
              before continuing.
            </p>
          )}
          {mutation.isError && (
            <p className="identity-error event-message" role="alert">
              {roundWriteMessage(
                mutation.error,
                "Couldn’t confirm entrants. Check your connection and retry.",
              )}
            </p>
          )}
          <div className="event-actions">
            <button
              type="button"
              className="button button-primary"
              disabled={mutation.isPending || chosen.length !== selected.size}
              onClick={() => mutation.mutate()}
            >
              {mutation.isPending ? "Confirming…" : "Confirm and lock"}
            </button>
            <button
              type="button"
              className="button button-secondary"
              disabled={mutation.isPending}
              onClick={() => {
                mutation.reset();
                setReviewing(false);
                selectHeading.current?.focus();
              }}
            >
              Edit selection
            </button>
          </div>
        </div>
      ) : (
        <div className="entry-roster-panel">
          <ul className="entry-roster-list" aria-label="Active players">
            {players.map((player) => (
              <li key={player.uid}>
                <label className="entry-player-option">
                  <input
                    type="checkbox"
                    checked={selected.has(player.uid)}
                    disabled={
                      posting ||
                      (!selected.has(player.uid) &&
                        selected.size >= maxEventEntries)
                    }
                    onChange={(change) => {
                      const checked = change.target.checked;
                      setSelected((previous) => {
                        const next = new Set(previous);
                        if (checked) next.add(player.uid);
                        else next.delete(player.uid);
                        return next;
                      });
                    }}
                  />
                  <span className="entry-player-name">
                    {player.displayName}
                  </span>
                  <span className="entry-player-group">
                    {groupNames[player.group]}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {roster.hasNextPage && (
            <button
              type="button"
              className="text-link entry-more-players"
              disabled={roster.isFetching}
              onClick={() => void roster.fetchNextPage()}
            >
              {roster.isFetchingNextPage
                ? "Loading players…"
                : roster.isFetchNextPageError
                  ? "Retry loading players"
                  : "Load more players"}
            </button>
          )}
          <div className="entry-selection-actions">
            <p className="event-hint" aria-live="polite">
              {selected.size} selected
            </p>
            {lineup !== undefined && (
              <button
                type="button"
                className="button button-primary"
                disabled={posting || !chosen.length || missing || !changed}
                onClick={() => post([...selected])}
              >
                {posting ? "Saving…" : lineup ? "Update lineup" : "Post lineup"}
              </button>
            )}
            <button
              type="button"
              className={
                lineup === undefined
                  ? "button button-primary"
                  : "button button-secondary"
              }
              disabled={selected.size === 0 || posting || missing}
              onClick={() => setReviewing(true)}
            >
              {lineup === undefined ? "Review selection" : "Review & lock"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function SlotGrid({
  uid,
  events,
  identity,
  official,
  courses,
  today,
  event,
  round,
  entries,
  editable,
}: EntryServices &
  ResultServices & {
    event: GolfEvent;
    round: GolfEventRound;
    entries: EventRoundEntries;
    editable: boolean;
  }) {
  const client = useQueryClient();
  const scope = eventsKey(uid);
  const slotsKey = [...scope, "slots", round.id];
  const slots = useQuery({
    queryKey: slotsKey,
    queryFn: () => events.listOfficialSlots(round, event.type),
  });
  const roster = useQuery({
    queryKey: [...scope, "entrant-roster", round.id],
    queryFn: () =>
      Promise.all(
        entries.expectedPlayerIds.map((id) => identity.getRosterEntry(id)),
      ),
  });
  const [processed, setProcessed] = useState(0);
  const [resultEntry, setResultEntry] = useState(false);
  const [selectedCorrection, setSelectedCorrection] = useState<string | null>(
    null,
  );
  const slotsHeading = useRef<HTMLHeadingElement>(null);
  const [failures, setFailures] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  const create = useMutation({
    mutationFn: async (players: string[]) => {
      setProcessed(0);
      setFailures(new Map());
      const errors = await saveRoundRows(
        players,
        (playerId) => events.createOfficialSlot(uid, round.id, playerId),
        setProcessed,
      );
      setFailures(
        new Map(
          errors.map(({ row, error }) => [
            row,
            roundWriteMessage(
              error,
              "Slot creation failed. Retry the missing slots.",
            ),
          ]),
        ),
      );
      await slots.refetch();
      void client.invalidateQueries({
        queryKey: officialRoundKey(uid),
        refetchType: "none",
      });
    },
  });
  if (slots.isPending || roster.isPending)
    return (
      <p className="event-empty" role="status">
        Loading score slots…
      </p>
    );
  if (slots.isError || roster.isError) {
    return (
      <EntriesLoadError
        message="The score slots or player records couldn’t be loaded."
        retry={() => {
          void slots.refetch();
          void roster.refetch();
        }}
      />
    );
  }
  const people = new Map(
    roster.data.flatMap((player) =>
      player ? [[player.uid, player] as const] : [],
    ),
  );
  const { rows, missing, pending } = summarizeEventSlots(
    entries.expectedPlayerIds,
    slots.data.records,
  );
  rows.sort((a, b) =>
    (people.get(a.playerId)?.displayName ?? "").localeCompare(
      people.get(b.playerId)?.displayName ?? "",
      "en-US",
    ),
  );
  const eligible = rows
    .filter(
      ({ playerId, slot }) => slot === null && people.get(playerId)?.active,
    )
    .map(({ playerId }) => playerId);
  const completeRead =
    slots.data.invalidCount === 0 &&
    slots.data.records.length === rows.length - missing;
  const pendingResults = rows.flatMap(({ playerId, slot }) => {
    const player = people.get(playerId);
    return slot &&
      slot.result.outcome === "pending" &&
      slot.playedOn <= today &&
      player
      ? [{ slot, name: player.displayName }]
      : [];
  });
  const selectedSlot = rows.find(
    ({ slot }) => slot && slot.id === selectedCorrection,
  )?.slot;

  async function applySavedSlots(saved: readonly OfficialRound[]) {
    // Leaving during a receipt read can start a fresh load of the whole grid.
    if (client.getQueryData(slotsKey) === undefined) return;
    const byId = new Map(saved.map((slot) => [slot.id, slot]));
    await client.cancelQueries({ queryKey: slotsKey, exact: true });
    client.setQueryData<typeof slots.data>(
      slotsKey,
      (current) =>
        current && {
          ...current,
          records: current.records.map((slot) => {
            const update = byId.get(slot.id);
            return update &&
              update.resultRevision >= slot.resultRevision &&
              update.updatedAt >= slot.updatedAt
              ? update
              : slot;
          }),
        },
    );
    void client.invalidateQueries({
      queryKey: slotsKey,
      exact: true,
      refetchType: "none",
    });
  }

  if (selectedSlot && selectedSlot.result.outcome !== "pending") {
    const player = people.get(selectedSlot.playerId);
    return (
      <CoachCorrection
        key={selectedSlot.id}
        uid={uid}
        official={official}
        courses={courses}
        today={today}
        name={player?.displayName ?? "Player record unavailable"}
        slot={selectedSlot}
        showPlayedSetup={
          selectedSlot.playedOn !== round.playedOn ||
          !sameGolfPayload(selectedSlot.courseSnapshot, round.courseSnapshot)
        }
        editable={
          Boolean(player) &&
          event.status !== "cancelled" &&
          round.status !== "cancelled"
        }
        onAcknowledged={() => {
          void client.invalidateQueries({
            queryKey: slotsKey,
            exact: true,
            refetchType: "none",
          });
          void client.invalidateQueries({
            queryKey: officialRoundKey(uid),
            refetchType: "none",
          });
          void client.invalidateQueries({
            queryKey: upcomingRoundsKey(uid),
            refetchType: "none",
          });
        }}
        applySlot={(saved) => applySavedSlots([saved])}
        back={(needsReload) => {
          if (needsReload)
            void client.resetQueries({ queryKey: slotsKey, exact: true });
          setSelectedCorrection(null);
          window.requestAnimationFrame(() => slotsHeading.current?.focus());
        }}
      />
    );
  }
  if (resultEntry && editable && completeRead && pendingResults.length > 0) {
    return (
      <CoachResultsForm
        uid={uid}
        official={official}
        rows={pendingResults}
        loadSlots={async (playerIds) => {
          void client.invalidateQueries({
            queryKey: officialRoundKey(uid),
            refetchType: "none",
          });
          const saved = await events.getOfficialSlots(
            round,
            event.type,
            playerIds,
          );
          await applySavedSlots(saved);
        }}
        back={() => {
          setResultEntry(false);
          window.requestAnimationFrame(() => slotsHeading.current?.focus());
        }}
      />
    );
  }

  return (
    <section aria-labelledby="score-slots-heading" className="score-slots">
      <header className="score-slots-header">
        <h2
          className="event-section-title"
          id="score-slots-heading"
          tabIndex={-1}
          ref={slotsHeading}
        >
          Score slots
        </h2>
        <div className="event-actions">
          {editable && completeRead && eligible.length > 0 && (
            <button
              type="button"
              className="button button-primary"
              disabled={create.isPending || slots.isFetching}
              onClick={() => create.mutate(eligible)}
            >
              {create.isPending ? "Creating slots…" : "Create missing slots"}
            </button>
          )}
          {editable && completeRead && pendingResults.length > 0 && (
            <button
              type="button"
              className={
                eligible.length > 0
                  ? "button button-secondary"
                  : "button button-primary"
              }
              disabled={create.isPending || slots.isFetching}
              onClick={async () => {
                const refreshed = await slots.refetch();
                if (refreshed.isSuccess) setResultEntry(true);
              }}
            >
              {slots.isFetching ? "Checking score slots…" : "Enter results"}
            </button>
          )}
        </div>
      </header>
      {!editable && (
        <p className="event-note">
          Slot creation requires an open round in the active season.
        </p>
      )}
      {!completeRead && (
        <p className="identity-error event-message" role="alert">
          Some slots couldn’t be matched to the confirmed entrants. Review the
          round records before creating more.
        </p>
      )}
      {create.isPending && (
        <p className="event-hint slot-progress" role="status">
          {processed} of {create.variables?.length ?? 0} attempted
        </p>
      )}
      <dl className="slot-counts">
        <div>
          <dt>Expected entrants</dt>
          <dd>{rows.length}</dd>
        </div>
        <div>
          <dt>Missing slots</dt>
          <dd>{completeRead ? missing : "—"}</dd>
        </div>
        <div>
          <dt>Pending results</dt>
          <dd>{completeRead ? pending : "—"}</dd>
        </div>
      </dl>
      <ul
        className="entry-roster-list entry-slot-list"
        aria-label="Entrant score slots"
      >
        {rows.map(({ playerId, slot }) => {
          const player = people.get(playerId);
          const failure = slot === null ? failures.get(playerId) : undefined;
          return (
            <li key={playerId}>
              <div className="entry-slot-row">
                <span className="entry-player-name">
                  {player?.displayName ?? "Player record unavailable"}
                </span>
                <span className="slot-row-status" data-missing={slot === null}>
                  {slot ? outcomeLabels[slot.result.outcome] : "Slot missing"}
                  {slot?.result.grossScore != null &&
                    ` · ${slot.result.grossScore}`}
                </span>
                {slot && slot.result.outcome !== "pending" && (
                  <button
                    className="text-link correction-slot-link"
                    type="button"
                    aria-label={`Result history for ${player?.displayName ?? "this player"}`}
                    onClick={() => setSelectedCorrection(slot.id)}
                  >
                    Result history
                  </button>
                )}
                {slot === null && !player?.active && (
                  <p className="event-hint">Player access is unavailable.</p>
                )}
                {failure && (
                  <p className="identity-error event-message" role="alert">
                    {failure}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
