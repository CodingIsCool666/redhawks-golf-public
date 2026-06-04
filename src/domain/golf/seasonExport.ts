import { compareRoundOrder, golfMetrics } from "./metrics";
import type { ActiveRound } from "./round";

type Cell = string | number | null;

function csvCell(value: Cell) {
  if (value === null) return "";
  if (typeof value === "number") return String(value);

  const formulaPrefix = /^[\s\p{Cc}]*[=+\-@＝＋－＠]|^ *[\t\r\n]/u;
  const text = formulaPrefix.test(value) ? `Text ${value}` : value;
  return `"${text.replaceAll('"', '""')}"`;
}

export function roundsCsv(
  records: readonly ActiveRound[],
  events: ReadonlyMap<string, "open" | "closed" | "cancelled">,
  includePlayerIds: boolean,
) {
  const headers = [
    "Round ID",
    ...(includePlayerIds ? ["Player ID"] : []),
    "Date played",
    "Round type",
    "Course",
    "Tee",
    "Holes",
    "Event status",
    "Outcome",
    "Saved strokes",
    "Scoring strokes to par",
    "Fairways hit",
    "Fairway opportunities recorded",
    "Greens hit",
    "Greens recorded",
    "Putts on fully recorded rounds",
    "Three-putt holes",
    "Three-putt holes recorded",
    "Scrambles made",
    "Scramble opportunities recorded",
    "Penalties on fully recorded rounds",
    "Up-and-downs made",
    "Up-and-down chances recorded",
    "Average 100-yard proximity (ft)",
    "100-yard approaches recorded",
    "3 or better inside 160 yards",
    "160-yard chances recorded",
  ];
  const rows: Cell[][] = [headers];
  const rounds = [...records].sort((first, second) =>
    compareRoundOrder(second, first),
  );
  for (const round of rounds) {
    const scope = {
      seasonId: round.seasonId,
      length: round.courseSnapshot.length,
    };
    const eventStatus = round.eventRoundId
      ? (events.get(round.eventRoundId) ?? null)
      : null;
    const metrics = golfMetrics(
      [round],
      round.kind === "practice"
        ? { ...scope, kind: "practice" }
        : {
            ...scope,
            kind: round.kind,
            eligibleEventRoundIds: new Set(
              eventStatus && eventStatus !== "cancelled"
                ? [round.eventRoundId]
                : [],
            ),
          },
    );
    rows.push([
      round.id,
      ...(includePlayerIds ? [round.playerId] : []),
      round.playedOn,
      round.kind,
      round.courseSnapshot.courseName,
      round.courseSnapshot.teeLabel,
      round.courseSnapshot.length,
      eventStatus,
      round.result.outcome,
      round.result.grossScore,
      metrics.scoringToPar.value,
      metrics.fir.numerator,
      metrics.fir.numerator === null ? null : metrics.fir.denominator,
      metrics.gir.numerator,
      metrics.gir.numerator === null ? null : metrics.gir.denominator,
      metrics.puttsPerRound.value,
      metrics.threePuttRate.numerator,
      metrics.threePuttRate.numerator === null
        ? null
        : metrics.threePuttRate.denominator,
      metrics.scrambling.numerator,
      metrics.scrambling.numerator === null
        ? null
        : metrics.scrambling.denominator,
      metrics.penaltiesPerRound.value,
      metrics.shortGame.upAndDown.numerator,
      metrics.shortGame.upAndDown.value === null
        ? null
        : metrics.shortGame.upAndDown.denominator,
      metrics.shortGame.proximity100.value,
      metrics.shortGame.proximity100.value === null
        ? null
        : metrics.shortGame.proximity100.denominator,
      metrics.shortGame.threeOrBetter160.numerator,
      metrics.shortGame.threeOrBetter160.value === null
        ? null
        : metrics.shortGame.threeOrBetter160.denominator,
    ]);
  }
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
