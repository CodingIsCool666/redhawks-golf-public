import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import type {
  PublishedRanking,
  RankingPublicationStore,
  RankingSettingsChange,
} from "../../application/golf/rankingPublisher";
import { demoTeamId } from "../../application/identity/repository";
import { rankingVisibilitySchema } from "../../domain/identity/schemas";
import type { Season, Team } from "../../domain/identity/schemas";

export const rankingVisibilityLabels = {
  coachOnly: "Coaches only",
  ownOnly: "Each player sees their own",
  team: "Active team members",
};

type SettingsReview = {
  change: RankingSettingsChange;
  team: Team;
  name?: string;
};

export function RankingAccessSettings({
  uid,
  team,
  season,
  publication,
  store,
  disabled,
  onBusyChange,
  refresh,
}: {
  uid: string;
  team: Team;
  season: Season | null;
  publication: PublishedRanking | null | undefined;
  store: RankingPublicationStore;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
  refresh: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<Team["rankingVisibility"] | null>(null);
  const [review, setReview] = useState<SettingsReview | null>(null);
  const [message, setMessage] = useState("");
  const summary = useRef<HTMLElement>(null);
  const current = choice ?? team.rankingVisibility;
  const next = useQuery({
    queryKey: ["rankings", demoTeamId, uid, team.activeSeasonId, "next-season"],
    queryFn: () => store.nextSeason(season?.endsOn ?? null),
    enabled: open,
    staleTime: 0,
  });
  const nextSeason = next.data;
  const save = useMutation({
    networkMode: "always",
    mutationFn: ({ change, team }: SettingsReview) => {
      if (!navigator.onLine) throw new Error("Connection unavailable");
      return store.changeSettings(change, team);
    },
    onMutate() {
      onBusyChange(true);
      setMessage("");
    },
    async onSuccess(_, { change }) {
      setChoice(change.kind === "visibility" ? change.visibility : null);
      setReview(null);
      setMessage(
        change.kind === "season"
          ? "Season switched."
          : change.kind === "withdraw"
            ? "Ranking withdrawn."
            : "Visibility updated.",
      );
      await refresh();
      setChoice(null);
      summary.current?.focus();
    },
    onSettled() {
      onBusyChange(false);
    },
  });
  const blocked = disabled || save.isPending;
  const focusHeading = useCallback((heading: HTMLHeadingElement | null) => {
    heading?.focus();
  }, []);

  function startReview(change: RankingSettingsChange, name?: string) {
    setReview({ change, team, name });
    setMessage("");
    save.reset();
  }

  return (
    <details
      className="ranking-access"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary ref={summary}>Manage ranking access</summary>
      <div className="ranking-access-fields">
        <div className="ranking-access-actions">
          <label className="scoring-kind">
            Player visibility
            <select
              value={current}
              disabled={blocked || review !== null}
              onChange={(event) =>
                setChoice(rankingVisibilitySchema.parse(event.target.value))
              }
            >
              {rankingVisibilitySchema.options.map((visibility) => (
                <option key={visibility} value={visibility}>
                  {rankingVisibilityLabels[visibility]}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="button button-secondary"
            disabled={
              blocked || review !== null || team.rankingVisibility === current
            }
            onClick={() =>
              startReview({ kind: "visibility", visibility: current })
            }
          >
            Review visibility change
          </button>
          {publication && (
            <button
              type="button"
              className="button button-secondary"
              disabled={blocked || review !== null}
              onClick={() => startReview({ kind: "withdraw" })}
            >
              Withdraw ranking
            </button>
          )}
        </div>
        {open && next.isPending && (
          <p className="entry-hint" role="status">
            Checking season options…
          </p>
        )}
        {next.isError && (
          <p className="entry-hint" role="alert">
            Season options couldn’t be loaded.{" "}
            <button
              type="button"
              className="text-link"
              onClick={() => void next.refetch()}
            >
              Try again
            </button>
          </p>
        )}
        {nextSeason && (
          <div className="ranking-access-actions">
            <p className="entry-hint">Next season · {nextSeason.season.name}</p>
            <button
              type="button"
              className="button button-secondary"
              disabled={blocked || review !== null}
              onClick={() =>
                startReview(
                  { kind: "season", seasonId: nextSeason.id },
                  nextSeason.season.name,
                )
              }
            >
              Review season switch
            </button>
          </div>
        )}
        {review && (
          <section
            className="ranking-access-confirm"
            aria-labelledby="ranking-access-title"
          >
            <h3 id="ranking-access-title" tabIndex={-1} ref={focusHeading}>
              {review.change.kind === "season"
                ? `Switch to ${review.name}`
                : review.change.kind === "withdraw"
                  ? "Withdraw current ranking"
                  : "Change ranking visibility"}
            </h3>
            <p className="entry-hint">
              {review.change.kind === "season"
                ? "The new season starts without a ranking. The current season’s standings become coach history."
                : review.change.kind === "withdraw"
                  ? "Current player access ends. Coaches keep the published snapshot for review."
                  : `Allow “${rankingVisibilityLabels[review.change.visibility]}” for future publications. This clears the current ranking if one is published.`}
            </p>
            <div className="ranking-form-actions">
              <button
                type="button"
                className="button button-primary"
                disabled={blocked}
                onClick={() => save.mutate(review)}
              >
                {save.isPending ? "Saving…" : "Confirm change"}
              </button>
              <button
                type="button"
                className="button button-secondary"
                disabled={blocked}
                onClick={() => {
                  setReview(null);
                  save.reset();
                  summary.current?.focus();
                }}
              >
                Cancel
              </button>
            </div>
            {save.isPending && (
              <p className="entry-hint" role="status">
                Updating ranking access…
              </p>
            )}
            {save.isError && (
              <p className="identity-error" role="alert">
                The change couldn’t be confirmed.{" "}
                <button
                  type="button"
                  className="text-link"
                  onClick={async () => {
                    await refresh();
                    setReview(null);
                    setChoice(null);
                    save.reset();
                    summary.current?.focus();
                  }}
                >
                  Refresh settings
                </button>
              </p>
            )}
          </section>
        )}
        {message && (
          <p className="entry-hint" role="status">
            {message}
          </p>
        )}
      </div>
    </details>
  );
}
