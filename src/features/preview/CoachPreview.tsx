import { ArrowLeft, ArrowRight, ChevronRight } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { MissingPage } from "./MissingPage";
import { PageHeading } from "./PageHeading";
import { RoundList } from "./PlayerPreview";
import {
  formatSampleDate,
  samplePlayers,
  sampleRounds,
  sampleSeason,
} from "./sampleData";

function RosterTable() {
  return (
    <table className="data-table roster-table">
      <caption className="sr-only">Practice activity by player</caption>
      <thead>
        <tr>
          <th scope="col">Player</th>
          <th scope="col" className="roster-group">
            Group
          </th>
          <th scope="col" className="roster-count">
            Rounds
          </th>
          <th scope="col">Last round</th>
        </tr>
      </thead>
      <tbody>
        {samplePlayers.map((player) => {
          const rounds = sampleRounds.filter(
            (round) => round.playerId === player.id,
          );
          const latest = rounds[0];
          return (
            <tr key={player.id}>
              <th scope="row">
                <Link
                  className="roster-player-link"
                  to={"/preview/coach/players/" + player.id}
                >
                  <span>
                    {player.name}
                    <small className="roster-mobile-group">
                      {player.group}
                    </small>
                  </span>
                  <ChevronRight size={16} aria-hidden="true" />
                </Link>
              </th>
              <td className="roster-group">{player.group}</td>
              <td className="roster-count">{rounds.length}</td>
              <td>
                {latest ? (
                  <>
                    <span className="roster-latest">
                      <strong>{latest.gross}</strong>
                      <span className="sr-only"> strokes</span>
                      <span className="muted"> · {latest.length} holes</span>
                    </span>
                    <time className="roster-date" dateTime={latest.playedOn}>
                      {formatSampleDate(latest.playedOn)}
                    </time>
                  </>
                ) : (
                  <span className="muted">None</span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function CoachOverview() {
  const nines = sampleRounds.filter((round) => round.length === 9).length;
  const eighteens = sampleRounds.length - nines;

  return (
    <>
      <PageHeading
        title="Team overview"
        context={sampleSeason + " · Practice"}
        action={
          <Link className="button button-primary" to="/preview/coach/players">
            View roster <ArrowRight size={17} aria-hidden="true" />
          </Link>
        }
      />
      <dl className="panel season-summary">
        <div>
          <dt>Active players</dt>
          <dd>{samplePlayers.length}</dd>
        </div>
        <div>
          <dt>9-hole rounds</dt>
          <dd>{nines}</dd>
        </div>
        <div>
          <dt>18-hole rounds</dt>
          <dd>{eighteens}</dd>
        </div>
      </dl>
      <section className="panel" aria-labelledby="player-activity">
        <div className="panel-heading">
          <h2 id="player-activity">Player activity</h2>
        </div>
        <RosterTable />
      </section>
    </>
  );
}

export function CoachPlayers() {
  return (
    <>
      <PageHeading title="Players" context={sampleSeason} />
      <section className="panel" aria-label="Team roster">
        <RosterTable />
      </section>
    </>
  );
}

export function CoachPlayer() {
  const { playerId } = useParams();
  const player = samplePlayers.find((item) => item.id === playerId);

  if (!player) {
    return (
      <MissingPage
        title="Player unavailable"
        message="There’s no sample player at this address."
        to="/preview/coach/players"
        label="Back to players"
      />
    );
  }

  const rounds = sampleRounds.filter((round) => round.playerId === player.id);

  return (
    <>
      <Link className="back-link" to="/preview/coach/players">
        <ArrowLeft size={17} aria-hidden="true" /> Players
      </Link>
      <PageHeading
        title={player.name}
        context={sampleSeason + " · " + player.group}
      />
      <section className="panel detail-panel" aria-labelledby="player-rounds">
        <div className="panel-heading">
          <h2 id="player-rounds">Practice rounds</h2>
        </div>
        <RoundList rounds={rounds} basePath="/preview/coach/rounds" />
      </section>
    </>
  );
}
