import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { useCallback, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import { ZodError } from "zod";
import {
  loadRankingPreview,
  maxRankingPlayers,
  previewReadiness,
} from "../../application/golf/rankingPreview";
import type {
  RankingPreview,
  RankingVisibility,
} from "../../application/golf/rankingPreview";
import type {
  EventRepository,
  OfficialRoundRepository,
} from "../../application/golf/repositories";
import { demoTeamId } from "../../application/identity/repository";
import type { IdentityRepository } from "../../application/identity/repository";
import {
  RankingInputError,
  versionRankingPolicy,
} from "../../domain/golf/ranking";
import type { RankingPolicy } from "../../domain/golf/ranking";
import "../practice/practice.css";
import "./rankings.css";

type Draft = {
  metric: RankingPolicy["metric"];
  window: string;
  minimum: string;
  eligibleKinds: RankingPolicy["eligibleKinds"];
  visibility: RankingVisibility;
};

const audiences = {
  coachOnly: "Coaches only",
  ownOnly: "Each player sees their own",
  team: "Active team members",
};

type PreviewRequest = {
  action: "calculate" | "check";
  policy: RankingPolicy;
  visibility: RankingVisibility;
};

export function CoachRankingPreview({
  uid,
  identity,
  events,
  official,
}: {
  uid: string;
  identity: IdentityRepository;
  events: EventRepository;
  official: OfficialRoundRepository;
}) {
  const [draft, setDraft] = useState<Draft>({
    metric: "normalizedMean",
    window: "10",
    minimum: "5",
    eligibleKinds: ["tournament", "qualifier"],
    visibility: "coachOnly",
  });
  const [preview, setPreview] = useState<RankingPreview | null>(null);
  const [sourceChanged, setSourceChanged] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [checked, setChecked] = useState(false);
  const [policyError, setPolicyError] = useState("");
  const access = useQuery({
    queryKey: ["identity", demoTeamId, uid, "team"],
    queryFn: () => identity.getTeamContext(),
  });
  const seasonId = access.data?.team.activeSeasonId;
  const request = useMutation({
    mutationFn: ({ policy, visibility }: PreviewRequest) =>
      loadRankingPreview({ policy, visibility, identity, events, official }),
    onSuccess(next, { action }) {
      if (action === "calculate") {
        setPreview(next);
        setSourceChanged(false);
        setAcknowledged(false);
        setChecked(false);
      } else if (next.sourceFingerprint === preview?.sourceFingerprint) {
        setPreview(next);
        setSourceChanged(false);
        setChecked(true);
      } else {
        setSourceChanged(true);
        setAcknowledged(false);
        setChecked(false);
      }
    },
    onError() {
      setSourceChanged(true);
      setAcknowledged(false);
      setChecked(false);
    },
  });

  function edit(change: Partial<Draft>) {
    setDraft((current) => ({ ...current, ...change }));
    setPreview(null);
    setAcknowledged(false);
    setPolicyError("");
    request.reset();
  }

  function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!seasonId || request.isPending) return;
    if (!draft.eligibleKinds.length) {
      setPolicyError("Select at least one round type.");
      return;
    }
    try {
      const policy = versionRankingPolicy(
        {
          seasonId,
          name: "Overall ranking",
          eligibleKinds: draft.eligibleKinds,
          length: 18,
          metric: draft.metric,
          windowSize: Number(draft.window),
          minimumRounds: Number(draft.minimum),
          tieDecimals: 1,
          groupMode: "team",
        },
        { createdBy: uid, createdAt: Date.now() },
        null,
      );
      setPolicyError("");
      request.mutate({
        action: "calculate",
        policy,
        visibility: draft.visibility,
      });
    } catch (error) {
      setPolicyError(
        error instanceof ZodError
          ? (error.issues[0]?.message ?? "Check the scoring policy.")
          : "The scoring policy couldn’t be opened.",
      );
    }
  }

  return (
    <div className="ranking-workspace">
      <Link className="entry-back" to="/coach/overview">
        <ArrowLeft size={17} aria-hidden="true" /> Performance
      </Link>
      <header className="practice-heading">
        <div>
          {access.data?.season && (
            <p className="practice-overline">{access.data.season.name}</p>
          )}
          <h1>Ranking preview</h1>
        </div>
      </header>
      {access.isPending && <p role="status">Loading the active season…</p>}
      {access.isError && (
        <p role="alert">
          The active season couldn’t be loaded.{" "}
          <button
            type="button"
            className="text-link"
            onClick={() => void access.refetch()}
          >
            Try again
          </button>
        </p>
      )}
      {access.isSuccess && !seasonId && (
        <p className="practice-empty">
          A ranking preview needs an active season.
        </p>
      )}
      {seasonId && !access.isError && (
        <form
          onSubmit={calculate}
          className="ranking-policy-form"
          aria-label="Scoring policy"
        >
          <h2>Scoring policy</h2>
          <p className="entry-hint">
            Use the latest eligible 18-hole rounds. Lower averages rank higher.
          </p>
          <fieldset className="ranking-fields" disabled={request.isPending}>
            <legend className="sr-only">Ranking settings</legend>
            <label className="scoring-kind">
              Ranking metric
              <select
                value={draft.metric}
                onChange={(event) =>
                  edit({
                    metric:
                      event.target.value === "grossMean"
                        ? "grossMean"
                        : "normalizedMean",
                  })
                }
              >
                <option value="normalizedMean">Normalized mean</option>
                <option value="grossMean">Gross mean</option>
              </select>
            </label>
            <label className="scoring-kind">
              Latest rounds
              <input
                type="number"
                value={draft.window}
                min={5}
                max={30}
                required
                onChange={(event) => edit({ window: event.target.value })}
              />
            </label>
            <label className="scoring-kind">
              Minimum rounds
              <input
                type="number"
                value={draft.minimum}
                min={1}
                max={30}
                required
                onChange={(event) => edit({ minimum: event.target.value })}
              />
            </label>
            <fieldset className="ranking-kinds">
              <legend>Eligible rounds</legend>
              {(["tournament", "qualifier"] as const).map((kind) => (
                <label key={kind}>
                  <input
                    type="checkbox"
                    checked={draft.eligibleKinds.includes(kind)}
                    onChange={(event) =>
                      edit({
                        eligibleKinds: event.target.checked
                          ? [...draft.eligibleKinds, kind]
                          : draft.eligibleKinds.filter(
                              (entry) => entry !== kind,
                            ),
                      })
                    }
                  />
                  {kind === "tournament" ? "Tournaments" : "Qualifiers"}
                </label>
              ))}
            </fieldset>
            <label className="scoring-kind ranking-audience">
              Proposed audience
              <select
                value={draft.visibility}
                onChange={(event) => {
                  const value = event.target.value;
                  edit({
                    visibility:
                      value === "team" || value === "ownOnly"
                        ? value
                        : "coachOnly",
                  });
                }}
              >
                <option value="coachOnly">{audiences.coachOnly}</option>
                <option value="ownOnly">{audiences.ownOnly}</option>
                <option value="team">{audiences.team}</option>
              </select>
            </label>
          </fieldset>
          {policyError && (
            <p className="identity-error" role="alert">
              {policyError}
            </p>
          )}
          <div className="ranking-form-actions">
            <button
              type="submit"
              className="button button-primary"
              disabled={request.isPending}
            >
              {preview ? "Recalculate preview" : "Calculate preview"}
            </button>
            {request.isPending && (
              <p className="entry-hint" role="status">
                {request.variables?.action === "check"
                  ? "Checking for scoring changes…"
                  : "Reading the season’s roster and official scores…"}
              </p>
            )}
          </div>
        </form>
      )}
      {request.isError && (
        <p className="identity-error" role="alert">
          {request.error instanceof RankingInputError
            ? request.error.message
            : "Ranking data couldn’t be checked. Try calculating the preview again."}
        </p>
      )}
      {preview && (
        <PreviewResults
          key={preview.sourceFingerprint}
          preview={preview}
          sourceChanged={sourceChanged || seasonId !== preview.policy.seasonId}
          acknowledged={acknowledged}
          setAcknowledged={setAcknowledged}
          checked={checked}
          busy={request.isPending}
          checkForChanges={() =>
            request.mutate({
              action: "check",
              policy: preview.policy,
              visibility: preview.visibility,
            })
          }
        />
      )}
    </div>
  );
}

function PreviewResults({
  preview,
  sourceChanged,
  acknowledged,
  setAcknowledged,
  checked,
  busy,
  checkForChanges,
}: {
  preview: RankingPreview;
  sourceChanged: boolean;
  acknowledged: boolean;
  setAcknowledged: (value: boolean) => void;
  checked: boolean;
  busy: boolean;
  checkForChanges: () => void;
}) {
  const { ranking, policy } = preview;
  const focusHeading = useCallback((heading: HTMLHeadingElement | null) => {
    heading?.focus();
  }, []);
  const status = previewReadiness(preview, sourceChanged, acknowledged);
  const showAcknowledgment =
    previewReadiness(preview, sourceChanged, false) === "reviewRequired";
  const notes = [
    ["Missing score slots", preview.missingSlots],
    ["Played rounds without locked entrants", preview.unlockedPlayedRounds],
    ["Results awaiting confirmation", ranking.excluded.pending],
    ["Rounds missing a tee rating", ranking.excluded.missingRating],
    ["Cancelled rounds excluded", ranking.excluded.cancelled],
    ["Non-completed results excluded", ranking.excluded.nonCompleted],
    [
      "Results outside the ranking selection",
      ranking.excluded.wrongLength +
        ranking.excluded.inactivePlayer +
        ranking.excluded.outsideCutoff,
    ],
    ["Unreadable or repeated source records", preview.unreadable],
  ] as const;
  const statusText = {
    stale: "The ranking source needs review. Recalculate the preview.",
    unreadable:
      "Resolve the unreadable or repeated records before publication.",
    rosterTooLarge: `Publication supports up to ${maxRankingPlayers} active players.`,
    insufficientScores: "No player meets the minimum round count yet.",
    reviewRequired: "Review the missing data before publication.",
    ready: "Preview ready for coach review.",
  };
  const asOf = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: preview.timeZone,
  }).format(ranking.asOf);
  return (
    <section
      className="ranking-results"
      aria-labelledby="ranking-results-title"
    >
      <div className="ranking-results-heading">
        <div>
          <h2 id="ranking-results-title" tabIndex={-1} ref={focusHeading}>
            Preview standings
          </h2>
          <p className="entry-hint">
            As of {asOf} · {audiences[preview.visibility]}
          </p>
        </div>
        <button
          type="button"
          className="button button-secondary"
          disabled={busy}
          onClick={checkForChanges}
        >
          <RefreshCw size={16} aria-hidden="true" /> Check for changes
        </button>
      </div>
      <p className="entry-hint ranking-source">
        {ranking.rankedCount} ranked · {ranking.provisionalCount} provisional
        {" · "}
        {policy.metric === "normalizedMean"
          ? "Uses the played tee’s rating and slope"
          : "Gross averages reflect the course and tees played"}
      </p>
      {notes.some(([, count]) => count > 0) && (
        <dl
          className="ranking-coverage"
          aria-label="Ranking coverage and exclusions"
        >
          {notes
            .filter(([, count]) => count > 0)
            .map(([label, count]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{count}</dd>
              </div>
            ))}
        </dl>
      )}
      {showAcknowledgment && (
        <label className="ranking-acknowledgment">
          <input
            type="checkbox"
            checked={acknowledged}
            disabled={busy}
            onChange={(event) => setAcknowledged(event.target.checked)}
          />
          I reviewed the missing results and ratings in this preview.
        </label>
      )}
      {!busy && (
        <p className="ranking-status entry-hint" role="status">
          {checked && !sourceChanged && "Source records match this preview. "}
          {statusText[status]}
        </p>
      )}
      {ranking.entries.length > 0 && (
        <div className="coach-practice-table ranking-table">
          <table>
            <caption className="sr-only">Coach ranking preview</caption>
            <thead>
              <tr>
                <th scope="col">Rank</th>
                <th scope="col">Player</th>
                <th scope="col">Mean</th>
                <th scope="col">Used / eligible</th>
              </tr>
            </thead>
            <tbody>
              {ranking.entries.map((entry) => (
                <tr key={entry.playerId}>
                  <td>{entry.rank ?? "—"}</td>
                  <th scope="row">
                    {entry.displayName}
                    {entry.provisional && (
                      <span className="entry-hint">
                        {policy.minimumRounds - entry.roundsUsed.length} more
                        needed
                      </span>
                    )}
                  </th>
                  <td>
                    {entry.metricTenths === null
                      ? "—"
                      : (entry.metricTenths / 10).toFixed(1)}
                  </td>
                  <td>
                    {entry.roundsUsed.length} / {entry.eligibleRounds}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
