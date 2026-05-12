import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, RefreshCw } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Link } from "react-router-dom";
import { ZodError } from "zod";
import {
  loadRankingPreview,
  previewReadiness,
} from "../../application/golf/rankingPreview";
import type {
  RankingPreview,
  RankingVisibility,
} from "../../application/golf/rankingPreview";
import {
  RankingPublicationError,
  publishRanking,
  rankingVisibilityAllowed,
} from "../../application/golf/rankingPublisher";
import type { RankingPublicationStore } from "../../application/golf/rankingPublisher";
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
import { rankingPlayerLimit } from "../../domain/golf/rankingPublication";
import {
  RankingAccessSettings,
  rankingVisibilityLabels as audiences,
} from "./RankingAccessSettings";
import "../practice/practice.css";
import "./rankings.css";

type Draft = {
  metric: RankingPolicy["metric"];
  window: string;
  minimum: string;
  eligibleKinds: RankingPolicy["eligibleKinds"];
  visibility: RankingVisibility;
};

const publicationAccess = {
  coachOnly: "Only coaches can see this snapshot.",
  ownOnly: "Each player can see their own entry.",
  team: "Active team members can see these standings.",
};

type PreviewRequest = {
  action: "calculate" | "check";
  policy: RankingPolicy;
  visibility: RankingVisibility;
};

type PublicationAttempt = {
  id: string;
  preview: RankingPreview;
};

function formatRankingTime(time: number, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  }).format(time);
}

export function CoachRankingPreview({
  uid,
  identity,
  events,
  official,
  store,
}: {
  uid: string;
  identity: IdentityRepository;
  events: EventRepository;
  official: OfficialRoundRepository;
  store: RankingPublicationStore;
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
  const [confirming, setConfirming] = useState(false);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const attempt = useRef<PublicationAttempt | null>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const queryClient = useQueryClient();
  const access = useQuery({
    queryKey: ["identity", demoTeamId, uid, "team"],
    queryFn: () => identity.getTeamContext(),
  });
  const seasonId = access.data?.team.activeSeasonId;
  const publishedKey = ["rankings", demoTeamId, uid, seasonId, "publication"];
  const latest = useQuery({
    queryKey: publishedKey,
    queryFn: () => (seasonId ? store.latestReceipt(seasonId) : null),
    enabled: !!seasonId,
  });
  const receipt = latest.data;
  const freshness = useQuery({
    queryKey: ["rankings", demoTeamId, uid, receipt?.policyId, "source-status"],
    enabled: !!receipt && !latest.isError,
    refetchOnMount: "always",
    queryFn: async () => {
      if (!receipt) return null;
      const policy = await store.loadPolicy(receipt.policyId);
      if (!policy || policy.seasonId !== receipt.seasonId)
        throw new RankingPublicationError(
          "conflict",
          "The published policy couldn’t be read.",
        );
      const current = await loadRankingPreview({
        policy,
        visibility: receipt.visibility,
        identity,
        events,
        official,
      });
      return current.sourceFingerprint === receipt.sourceFingerprint
        ? "current"
        : "changed";
    },
  });
  const publication = useMutation({
    networkMode: "always",
    mutationFn: (selected: PublicationAttempt) => {
      if (!navigator.onLine)
        throw new Error("Reconnect to publish the ranking.");
      return publishRanking({
        uid,
        publicationId: selected.id,
        preview: selected.preview,
        acknowledged,
        store,
        loadPreview: () =>
          loadRankingPreview({
            policy: selected.preview.policy,
            visibility: selected.preview.visibility,
            identity,
            events,
            official,
          }),
      });
    },
    onSuccess(receipt) {
      setConfirming(false);
      setChecked(false);
      setPreview((current) =>
        current
          ? {
              ...current,
              activePolicyId: receipt.policyId,
              teamUpdatedAt: receipt.publishedAt,
            }
          : current,
      );
      queryClient.setQueryData(
        ["rankings", demoTeamId, uid, receipt.seasonId, "publication"],
        receipt,
      );
      void access.refetch();
    },
    onError(error) {
      if (
        error instanceof RankingInputError ||
        (error instanceof RankingPublicationError &&
          ["stale", "conflict", "visibility"].includes(error.code))
      ) {
        setSourceChanged(true);
        setAcknowledged(false);
      }
    },
  });
  const request = useMutation({
    mutationFn: ({ policy, visibility }: PreviewRequest) =>
      loadRankingPreview({ policy, visibility, identity, events, official }),
    onSuccess(next, { action }) {
      if (action === "calculate") {
        setPreview(next);
        setSourceChanged(false);
        setAcknowledged(false);
        setChecked(false);
        setConfirming(false);
        publication.reset();
        if (
          attempt.current?.preview.sourceFingerprint !==
            next.sourceFingerprint ||
          attempt.current?.preview.activePolicyId !== next.activePolicyId ||
          attempt.current?.preview.teamUpdatedAt !== next.teamUpdatedAt
        )
          attempt.current = null;
      } else if (
        next.sourceFingerprint === preview?.sourceFingerprint &&
        next.activePolicyId === preview.activePolicyId &&
        next.teamUpdatedAt === preview.teamUpdatedAt
      ) {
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
  const busy = request.isPending || publication.isPending || settingsBusy;
  const stale =
    sourceChanged ||
    seasonId !== preview?.policy.seasonId ||
    (!!preview &&
      !!access.data &&
      access.data.team.updatedAt > preview.teamUpdatedAt);
  const visibilityAllowed =
    preview !== null &&
    rankingVisibilityAllowed(
      preview.visibility,
      access.data?.team.rankingVisibility ?? preview.currentVisibility,
    );
  const alreadyPublished =
    preview !== null &&
    latest.data?.sourceFingerprint === preview.sourceFingerprint;
  const publishReady =
    preview !== null &&
    !busy &&
    !alreadyPublished &&
    visibilityAllowed &&
    previewReadiness(preview, stale, acknowledged) === "ready";
  const focusSection = useCallback((node: HTMLElement | null) => {
    node?.focus();
  }, []);

  function edit(change: Partial<Draft>) {
    setDraft((current) => ({ ...current, ...change }));
    setPreview(null);
    setAcknowledged(false);
    setPolicyError("");
    setConfirming(false);
    attempt.current = null;
    request.reset();
    publication.reset();
  }

  function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!seasonId || busy) return;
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

  function confirmPublication() {
    if (!preview || !publishReady) return;
    if (attempt.current === null)
      attempt.current = { id: crypto.randomUUID(), preview };
    publication.mutate(attempt.current);
  }

  function closeConfirmation() {
    setConfirming(false);
    publication.reset();
    requestAnimationFrame(() => reviewButton.current?.focus());
  }

  async function refreshRankingSettings() {
    setPreview(null);
    setAcknowledged(false);
    setChecked(false);
    setConfirming(false);
    setPolicyError("");
    attempt.current = null;
    publication.reset();
    request.reset();
    await Promise.all([access.refetch(), latest.refetch()]);
  }

  const publicationProblem = publication.isError
    ? publication.error instanceof RankingPublicationError ||
      publication.error instanceof RankingInputError
      ? publication.error.message
      : "Publication couldn’t be confirmed. Check your connection and try again."
    : null;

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
      {seasonId && access.data && !access.isError && (
        <div
          className="ranking-last-published"
          role="group"
          aria-label="Publication status"
        >
          <strong>Last published</strong>
          {latest.isPending || settingsBusy ? (
            <span role="status">Checking…</span>
          ) : latest.isError ? (
            <span>
              Status unavailable{" "}
              <button
                type="button"
                className="text-link"
                onClick={() => void latest.refetch()}
              >
                Retry
              </button>
            </span>
          ) : receipt ? (
            <span>
              <time dateTime={new Date(receipt.publishedAt).toISOString()}>
                {formatRankingTime(
                  receipt.publishedAt,
                  access.data.team.timezone,
                )}
              </time>
              {" · "}
              {audiences[receipt.visibility]}
              {" · "}
              <span
                role="status"
                className={
                  freshness.data === "changed" && !freshness.isFetching
                    ? "ranking-source-changed"
                    : undefined
                }
              >
                {freshness.isFetching || freshness.isPending
                  ? "Checking source records…"
                  : freshness.isError
                    ? "Source check unavailable"
                    : freshness.data === "current"
                      ? "Matches current records"
                      : "Source changed. Recalculate to update."}
              </span>
              {freshness.isError && (
                <button
                  type="button"
                  className="text-link ranking-source-retry"
                  onClick={() => void freshness.refetch()}
                >
                  Retry source check
                </button>
              )}
            </span>
          ) : (
            <span>No active publication this season</span>
          )}
        </div>
      )}
      {access.data && !access.isError && (
        <RankingAccessSettings
          uid={uid}
          team={access.data.team}
          season={access.data.season}
          publication={latest.isError ? null : receipt}
          store={store}
          disabled={
            request.isPending || publication.isPending || access.isFetching
          }
          onBusyChange={setSettingsBusy}
          refresh={refreshRankingSettings}
        />
      )}
      <div className="ranking-review-grid">
        {seasonId && !access.isError && (
          <form
            onSubmit={calculate}
            className="ranking-policy-form"
            aria-label="Scoring policy"
          >
            <h2>Scoring policy</h2>
            <p className="entry-hint">
              Use the latest eligible 18-hole rounds. Lower averages rank
              higher.
            </p>
            <fieldset
              className="ranking-fields"
              disabled={busy}
              aria-describedby={
                policyError ? "ranking-policy-error" : undefined
              }
            >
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
              <p
                className="identity-error"
                id="ranking-policy-error"
                role="alert"
              >
                {policyError}
              </p>
            )}
            <div className="ranking-form-actions">
              <button
                type="submit"
                className={`button ${preview ? "button-secondary" : "button-primary"}`}
                disabled={busy}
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
            {request.isError && (
              <p className="identity-error" role="alert">
                {request.error instanceof RankingInputError
                  ? request.error.message
                  : "Ranking data couldn’t be checked. Try calculating the preview again."}
              </p>
            )}
          </form>
        )}
        {preview && (
          <PreviewResults
            key={preview.sourceFingerprint}
            preview={preview}
            sourceChanged={stale}
            acknowledged={acknowledged}
            setAcknowledged={setAcknowledged}
            checked={checked}
            published={alreadyPublished}
            busy={busy}
            checkForChanges={() =>
              request.mutate({
                action: "check",
                policy: preview.policy,
                visibility: preview.visibility,
              })
            }
          >
            <div className="ranking-release">
              {alreadyPublished ? (
                <p
                  className="ranking-published"
                  role="status"
                  tabIndex={publication.isSuccess ? -1 : undefined}
                  ref={publication.isSuccess ? focusSection : undefined}
                >
                  <Check size={18} aria-hidden="true" />
                  {publication.isSuccess
                    ? "Ranking published"
                    : "These standings are already published"}
                </p>
              ) : !visibilityAllowed ? (
                <p className="entry-hint">
                  Current team visibility is “
                  {
                    audiences[
                      access.data?.team.rankingVisibility ??
                        preview.currentVisibility
                    ]
                  }
                  ”.
                </p>
              ) : confirming ? (
                <section
                  className="ranking-publish-confirm"
                  aria-labelledby="ranking-publish-title"
                >
                  <h3
                    id="ranking-publish-title"
                    tabIndex={-1}
                    ref={focusSection}
                  >
                    Publish standings
                  </h3>
                  <p>
                    {publicationAccess[preview.visibility]}
                    {latest.data && " It will replace the current publication."}
                  </p>
                  {acknowledged && (
                    <p className="entry-hint">
                      The coverage gaps above will be recorded with this
                      snapshot.
                    </p>
                  )}
                  <div className="ranking-form-actions">
                    <button
                      type="button"
                      className="button button-primary"
                      disabled={!publishReady}
                      onClick={confirmPublication}
                    >
                      {publication.isPending
                        ? "Publishing…"
                        : "Confirm publication"}
                    </button>
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={busy}
                      onClick={closeConfirmation}
                    >
                      Keep preview
                    </button>
                  </div>
                  {publication.isPending && (
                    <p className="entry-hint" role="status">
                      Checking official scores and saving the snapshot…
                    </p>
                  )}
                  {publicationProblem && (
                    <p className="identity-error" role="alert">
                      {publicationProblem}
                    </p>
                  )}
                </section>
              ) : (
                <button
                  type="button"
                  className="button button-primary"
                  ref={reviewButton}
                  disabled={!publishReady}
                  onClick={() => setConfirming(true)}
                >
                  Review publication
                </button>
              )}
            </div>
          </PreviewResults>
        )}
      </div>
    </div>
  );
}

function PreviewResults({
  preview,
  sourceChanged,
  acknowledged,
  setAcknowledged,
  checked,
  published,
  busy,
  checkForChanges,
  children,
}: {
  preview: RankingPreview;
  sourceChanged: boolean;
  acknowledged: boolean;
  setAcknowledged: (value: boolean) => void;
  checked: boolean;
  published: boolean;
  busy: boolean;
  checkForChanges: () => void;
  children: ReactNode;
}) {
  const { ranking, policy } = preview;
  const focusHeading = useCallback((heading: HTMLHeadingElement | null) => {
    heading?.focus();
  }, []);
  const status = previewReadiness(preview, sourceChanged, acknowledged);
  const showAcknowledgment =
    !published &&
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
    rosterTooLarge: `Publication supports up to ${rankingPlayerLimit} active players.`,
    insufficientScores: "No player meets the minimum round count yet.",
    reviewRequired: "Review the missing data before publication.",
    ready: "Preview ready for coach review.",
  };
  const asOf = formatRankingTime(ranking.asOf, preview.timeZone);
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
      {!busy && (!published || sourceChanged || checked) && (
        <p className="ranking-status entry-hint" role="status">
          {checked && !sourceChanged
            ? published
              ? "Source records match this publication."
              : "Source records match this preview. " + statusText[status]
            : statusText[status]}
        </p>
      )}
      {ranking.entries.length > 0 && (
        <div
          className="coach-practice-table ranking-table"
          role="region"
          aria-label="Ranking preview table"
          tabIndex={0}
        >
          <table>
            <caption className="sr-only">Coach ranking preview</caption>
            <colgroup>
              <col className="ranking-rank-column" />
              <col />
              <col className="ranking-mean-column" />
              <col className="ranking-coverage-column" />
            </colgroup>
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
      {children}
    </section>
  );
}
