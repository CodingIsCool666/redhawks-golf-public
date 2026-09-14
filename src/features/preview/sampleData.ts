import type { ShortGameCard } from "../../domain/golf/round";

type SampleHole = { number: number; par: number; strokes: number };

export type SampleRound = {
  id: string;
  playerId: string;
  playedOn: string;
  course: string;
  length: 9 | 18;
  segment: string;
  tee: string;
  par: number;
  gross: number;
  holes?: SampleHole[];
  shortGame?: ShortGameCard;
};

export const sampleSeason = "Fall 2026";

export const samplePlayers = [
  { id: "avery", name: "Avery Brooks", group: "Varsity" },
  { id: "cameron", name: "Cameron Vale", group: "Varsity" },
  { id: "jordan", name: "Jordan Reyes", group: "JV" },
  { id: "morgan", name: "Morgan Ellis", group: "JV" },
];

const cedarHoles = [
  { number: 1, par: 4, strokes: 4 },
  { number: 2, par: 5, strokes: 6 },
  { number: 3, par: 3, strokes: 3 },
  { number: 4, par: 4, strokes: 5 },
  { number: 5, par: 4, strokes: 4 },
  { number: 6, par: 3, strokes: 4 },
  { number: 7, par: 5, strokes: 6 },
  { number: 8, par: 4, strokes: 5 },
  { number: 9, par: 4, strokes: 5 },
];

export const featuredRound = {
  id: "cedar-bluff-9",
  playerId: "avery",
  playedOn: "2026-11-24",
  course: "Cedar Bluff",
  length: 9,
  segment: "Front nine",
  tee: "Blue tees",
  par: cedarHoles.reduce((total, hole) => total + hole.par, 0),
  gross: cedarHoles.reduce((total, hole) => total + hole.strokes, 0),
  holes: cedarHoles,
  shortGame: {
    h01: { upAndDown: true, proximityFeet: 6, strokesInside160: 3 },
    h04: { upAndDown: false, proximityFeet: 24, strokesInside160: 4 },
    h05: { upAndDown: null, proximityFeet: 12, strokesInside160: 3 },
    h07: { upAndDown: true, proximityFeet: null, strokesInside160: 3 },
  },
} satisfies SampleRound;

export const sampleRounds: SampleRound[] = [
  featuredRound,
  {
    id: "jordan-pecan-ridge-9",
    playerId: "jordan",
    playedOn: "2026-11-23",
    course: "Pecan Ridge",
    length: 9,
    segment: "Back nine",
    tee: "White tees",
    par: 36,
    gross: 45,
  },
  {
    id: "pecan-ridge-18",
    playerId: "avery",
    playedOn: "2026-11-21",
    course: "Pecan Ridge",
    length: 18,
    segment: "Full round",
    tee: "Blue tees",
    par: 72,
    gross: 82,
  },
  {
    id: "jordan-cedar-bluff-9",
    playerId: "jordan",
    playedOn: "2026-11-19",
    course: "Cedar Bluff",
    length: 9,
    segment: "Front nine",
    tee: "White tees",
    par: 36,
    gross: 47,
  },
  {
    id: "meadow-creek-9",
    playerId: "avery",
    playedOn: "2026-11-18",
    course: "Meadow Creek",
    length: 9,
    segment: "Back nine",
    tee: "Blue tees",
    par: 36,
    gross: 44,
    shortGame: {
      h11: { upAndDown: false, proximityFeet: 30, strokesInside160: 4 },
      h13: { upAndDown: true, proximityFeet: 8, strokesInside160: 3 },
      h18: { upAndDown: false, proximityFeet: null, strokesInside160: 4 },
    },
  },
  {
    id: "cameron-meadow-creek-18",
    playerId: "cameron",
    playedOn: "2026-11-16",
    course: "Meadow Creek",
    length: 18,
    segment: "Full round",
    tee: "Blue tees",
    par: 72,
    gross: 79,
  },
];

export const playerPreviewRounds = sampleRounds.filter(
  (round) => round.playerId === featuredRound.playerId,
);

const shortDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

export function formatSampleDate(playedOn: string) {
  return shortDate.format(new Date(playedOn + "T12:00:00Z"));
}
