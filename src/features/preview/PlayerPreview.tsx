import { ArrowLeft, ArrowRight, ChevronRight } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { HomePracticeCard } from "../practice/HomePracticeCard";
import { ScheduleView } from "../events/ScheduleView";
import type { ScheduleItem } from "../../domain/golf/schedule";
import { formatToPar, RoundScore } from "../practice/RoundScore";
import { RecordedShortGame } from "../practice/ScorecardSummary";
import { MissingPage } from "./MissingPage";
import { PageHeading } from "./PageHeading";
import {
  featuredRound,
  formatSampleDate,
  playerPreviewRounds,
  sampleRounds,
  sampleSeason,
  samplePlayers,
} from "./sampleData";
import type { SampleRound } from "./sampleData";
import { sampleAssignment, samplePracticePath } from "./samplePractice";

export function RoundList({
  rounds,
  basePath = "/preview/player/rounds",
}: {
  rounds: SampleRound[];
  basePath?: string;
}) {
  if (rounds.length === 0) {
    return (
      <p className="panel-empty">No sample practice rounds for this player.</p>
    );
  }

  return (
    <ul className="round-list">
      {rounds.map((round) => (
        <li key={round.id}>
          <Link className="round-row" to={basePath + "/" + round.id}>
            <span className="round-row-info">
              <span className="round-row-title">{round.course}</span>
              <span className="round-row-meta">
                <time dateTime={round.playedOn}>
                  {formatSampleDate(round.playedOn)}
                </time>
                <span aria-hidden="true"> · </span>
                {round.length} holes
              </span>
            </span>
            <RoundScore gross={round.gross} par={round.par} />
            <ChevronRight
              className="row-chevron"
              size={18}
              aria-hidden="true"
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function SampleCalendar({ home = false }: { home?: boolean }) {
  function fixture(
    name: string,
    date: string,
    course: string,
    names: string[],
    status: ScheduleItem["status"] = "open",
  ): ScheduleItem {
    const players = samplePlayers
      .filter((p) => names.includes(p.id))
      .map((p) => ({ name: p.name, self: p.id === "avery" }));
    return {
      id: date,
      eventId: date,
      name,
      date,
      course,
      players,
      holes: 18,
      sequence: 1,
      selected: players.some((p) => p.self),
      status,
      scorecardId: null,
      finished: false,
    };
  }
  return (
    <ScheduleView
      home={home}
      sample
      state="ready"
      today="2026-10-02"
      seasonName={`Sample data · ${sampleSeason}`}
      items={[
        fixture("Autumn Classic", "2026-10-05", "Oak Valley Golf Club", [
          "jordan",
          "morgan",
        ]),
        fixture("Redhawk Invitational", "2026-10-12", "Cedar Bluff Golf Club", [
          "avery",
          "cameron",
          "jordan",
        ]),
        fixture("Lakeside Open", "2026-10-23", "Lakeview Country Club", []),
        fixture("District Championship", "2026-11-02", "Cottonwood Creek", [
          "avery",
          "cameron",
        ]),
        fixture(
          "Fall Invitational",
          "2026-09-18",
          "Pecan Grove",
          ["avery", "morgan"],
          "closed",
        ),
      ]}
    />
  );
}

export function PlayerHome() {
  const round = featuredRound;
  const recent = playerPreviewRounds.filter((item) => item.id !== round.id);

  return (
    <>
      <h1 className="sr-only">My team</h1>
      <div className="player-home-overview">
        <div className="home-feature">
          <HomePracticeCard
            seasonName={`Sample data · ${sampleSeason}`}
            assignment={sampleAssignment}
            to={samplePracticePath}
          />
          <SampleCalendar home />
        </div>
        <section
          className="panel featured-round"
          aria-labelledby="latest-round"
        >
          <div className="featured-top">
            <div>
              <p className="section-note">Latest practice round</p>
              <h2 id="latest-round">{round.course}</h2>
              <p className="muted featured-meta">
                <time dateTime={round.playedOn}>
                  {formatSampleDate(round.playedOn)}
                </time>
                <span aria-hidden="true"> · </span>
                {round.segment}
              </p>
            </div>
            <div className="featured-score">
              <span className="featured-gross">{round.gross}</span>
              <span className="sr-only"> strokes</span>
              <span className="featured-to-par">
                {formatToPar(round.gross - round.par)} to par
              </span>
            </div>
          </div>
          <ol className="hole-strip" aria-label="Strokes by hole">
            {round.holes.map((hole) => (
              <li key={hole.number}>
                <span className="hole-strip-number" aria-hidden="true">
                  {hole.number}
                </span>
                <span className="hole-strip-score" aria-hidden="true">
                  {hole.strokes}
                </span>
                <span className="sr-only">
                  Hole {hole.number}, {hole.strokes} strokes
                </span>
              </li>
            ))}
          </ol>
          <div className="featured-footer">
            <span className="featured-spec">
              {round.length} holes · Par {round.par}
            </span>
            <Link
              className="button button-primary"
              to={"/preview/player/rounds/" + round.id}
            >
              View scorecard <ArrowRight size={17} aria-hidden="true" />
            </Link>
          </div>
        </section>
        <section className="panel" aria-labelledby="recent-rounds">
          <div className="panel-heading">
            <h2 id="recent-rounds">Recent rounds</h2>
            <Link className="text-link" to="/preview/player/rounds">
              View all <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
          <RoundList rounds={recent} />
        </section>
      </div>
    </>
  );
}

export function PlayerRounds() {
  return (
    <>
      <PageHeading title="Practice rounds" context={sampleSeason} />
      <section
        className="panel detail-panel"
        aria-label="Practice round history"
      >
        <RoundList rounds={playerPreviewRounds} />
      </section>
    </>
  );
}

export function SampleScorecard({ role }: { role: "player" | "coach" }) {
  const { roundId } = useParams();
  const rounds = role === "coach" ? sampleRounds : playerPreviewRounds;
  const round = rounds.find((item) => item.id === roundId);
  const historyPath =
    role === "coach" ? "/preview/coach/players" : "/preview/player/rounds";
  const historyLabel = role === "coach" ? "Players" : "Practice rounds";

  if (!round) {
    return (
      <MissingPage
        title="Round unavailable"
        message="There’s no sample round at this address."
        to={historyPath}
        label={"Back to " + historyLabel.toLowerCase()}
      />
    );
  }

  const detailPath =
    role === "coach" ? "/preview/coach/players/" + round.playerId : historyPath;

  return (
    <>
      <Link className="back-link" to={detailPath}>
        <ArrowLeft size={17} aria-hidden="true" />
        {role === "coach" ? "Player profile" : historyLabel}
      </Link>
      <PageHeading title={round.course} context="Practice round" />
      <section className="panel detail-panel" aria-label="Round scorecard">
        <div className="preview-scorecard-summary">
          <div className="min-w-0">
            <h2>{round.segment}</h2>
            <p className="muted">
              <time dateTime={round.playedOn}>
                {formatSampleDate(round.playedOn)}
              </time>
              <span aria-hidden="true"> · </span>
              {round.tee}
              <span aria-hidden="true"> · </span>
              Par {round.par}
            </p>
          </div>
          <div className="featured-score">
            <span className="featured-gross">{round.gross}</span>
            <span className="sr-only"> strokes</span>
            <span className="featured-to-par">
              {formatToPar(round.gross - round.par)} to par
            </span>
          </div>
        </div>
        {round.holes ? (
          <table className="data-table scorecard-table">
            <caption className="sr-only">Strokes by hole</caption>
            <thead>
              <tr>
                <th scope="col">Hole</th>
                <th scope="col">Par</th>
                <th scope="col" aria-label="Strokes">
                  Score
                </th>
                <th scope="col" aria-label="To par">
                  +/−
                </th>
              </tr>
            </thead>
            <tbody>
              {round.holes.map((hole) => (
                <tr key={hole.number}>
                  <th scope="row">{hole.number}</th>
                  <td>{hole.par}</td>
                  <td className="font-semibold">{hole.strokes}</td>
                  <td className="muted">
                    {formatToPar(hole.strokes - hole.par)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total</th>
                <td>{round.par}</td>
                <td>{round.gross}</td>
                <td>{formatToPar(round.gross - round.par)}</td>
              </tr>
            </tfoot>
          </table>
        ) : (
          <p className="panel-empty">
            {round.shortGame
              ? "No hole-by-hole scores were recorded."
              : "This score-only round has no hole-by-hole results."}
          </p>
        )}
        {round.shortGame && <RecordedShortGame card={round.shortGame} />}
      </section>
    </>
  );
}
