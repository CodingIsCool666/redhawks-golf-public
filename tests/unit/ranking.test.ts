import { webcrypto } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  loadRankingPreview,
  previewReadiness,
} from "../../src/application/golf/rankingPreview";
import type { GolfEvent, GolfEventRound } from "../../src/domain/golf/event";
import {
  rankSeason,
  rankingPolicySchema,
  versionRankingPolicy,
} from "../../src/domain/golf/ranking";
import { decodeRound, scoreOnlyDetail } from "../../src/domain/golf/round";
import type { OfficialRound, RoundRecord } from "../../src/domain/golf/round";
import { officialRoundId } from "../../src/domain/golf/values";
import { fixtureSeason, fixtureSnapshot, practiceId } from "../fixtures/golf";

const player = "fixture-player";
const coach = "fixture-coach";
const asOf = Date.parse("2026-11-30T18:00:00Z");
const stamp = asOf - 1000;
const season = {
  id: fixtureSeason,
  startsOn: "2026-08-15",
  endsOn: "2026-11-30",
};
const audit = { schemaVersion: 1, createdBy: coach, createdAt: stamp } as const;
const settings = {
  seasonId: season.id,
  name: "Fictional scoring policy",
  eligibleKinds: ["tournament", "qualifier"],
  length: 18,
  metric: "grossMean",
  windowSize: 5,
  minimumRounds: 5,
  tieDecimals: 1,
  groupMode: "team",
} as const;

type Fixture = {
  slot: OfficialRound;
  event: GolfEvent;
  round: GolfEventRound;
};

function fixture(
  key: string,
  playerId: string,
  grossScore: number | null,
  options: {
    outcome?: OfficialRound["result"]["outcome"];
    kind?: OfficialRound["kind"];
    length?: 9 | 18;
    playedOn?: string;
    sequence?: number;
    eventStatus?: GolfEvent["status"];
    roundStatus?: GolfEventRound["status"];
    courseRatingTenths?: number | null;
    slopeRating?: number | null;
    resultUpdatedAt?: number;
    reportedGross?: number;
  } = {},
): Fixture {
  const event: GolfEvent = {
    ...audit,
    id: "event-" + key,
    seasonId: season.id,
    name: "Fictional stroke play",
    type: options.kind ?? "tournament",
    format: "individualStrokePlay",
    status: options.eventStatus ?? "open",
    updatedAt: stamp,
  };
  const snapshot = fixtureSnapshot(options.length === 9 ? "back9" : "full18");
  const courseSnapshot = {
    ...snapshot,
    courseRatingTenths:
      options.courseRatingTenths === undefined
        ? snapshot.courseRatingTenths
        : options.courseRatingTenths,
    slopeRating:
      options.slopeRating === undefined
        ? snapshot.slopeRating
        : options.slopeRating,
  };
  const round: GolfEventRound = {
    ...audit,
    id: "round-" + key,
    eventId: event.id,
    seasonId: season.id,
    sequence: options.sequence ?? 1,
    playedOn: options.playedOn ?? "2026-11-20",
    courseSnapshot,
    setupLockedAt: stamp,
    status: options.roundStatus ?? "open",
    updatedAt: stamp,
  };
  const outcome = options.outcome ?? "completed";
  const pending = outcome === "pending";
  const reportedGross = options.reportedGross;
  const hasDetail = reportedGross !== undefined;
  const slot = decodeRound(officialRoundId(event.id, round.id, playerId), {
    ...audit,
    updatedAt: stamp,
    playerId,
    recordState: "active",
    kind: event.type,
    seasonId: season.id,
    playedOn: round.playedOn,
    courseSnapshot,
    eventId: event.id,
    eventRoundId: round.id,
    eventSequence: round.sequence,
    groupAtPlay: null,
    lastCorrectionId: null,
    result: {
      outcome,
      grossScore,
      source: "coach",
      confirmedAt: pending ? null : stamp,
      confirmedBy: pending ? null : coach,
      externalKey: null,
    },
    resultRevision: pending ? 0 : 1,
    resultUpdatedAt: options.resultUpdatedAt ?? stamp,
    detail: hasDetail ? scoreOnlyDetail(reportedGross) : { mode: "none" },
    detailRevision: hasDetail ? 1 : 0,
    detailUpdatedAt: hasDetail ? stamp : null,
    detailUpdatedBy: hasDetail ? playerId : null,
  });
  if (slot.kind === "practice")
    throw new Error("Expected an official slot fixture.");
  return { slot, event, round };
}

function practice(): RoundRecord {
  return decodeRound(practiceId(45), {
    ...audit,
    createdBy: player,
    updatedAt: stamp,
    seasonId: season.id,
    playerId: player,
    recordState: "active",
    kind: "practice",
    playedOn: "2026-11-29",
    courseSnapshot: fixtureSnapshot(),
    eventId: null,
    eventRoundId: null,
    eventSequence: null,
    groupAtPlay: null,
    lastCorrectionId: null,
    result: {
      outcome: "completed",
      grossScore: 60,
      source: "player",
      confirmedAt: null,
      confirmedBy: null,
      externalKey: null,
    },
    resultRevision: 1,
    resultUpdatedAt: stamp,
    detail: scoreOnlyDetail(60),
    detailRevision: 1,
    detailUpdatedAt: stamp,
    detailUpdatedBy: player,
  });
}

const defaultRoster = [
  { uid: player, displayName: "Sample Player", group: "varsity", active: true },
  { uid: "former", displayName: "Former Player", group: "jv", active: false },
] as const;

function source(
  fixtures: readonly Fixture[],
  roster: Parameters<typeof rankSeason>[2]["roster"] = defaultRoster,
  extra: readonly RoundRecord[] = [],
) {
  return {
    roster,
    asOf,
    rounds: [...fixtures.map(({ slot }) => slot), ...extra],
    events: new Map(fixtures.map(({ event }) => [event.id, event])),
    eventRounds: new Map(fixtures.map(({ round }) => [round.id, round])),
  };
}

describe("ranking policies", () => {
  it("versions validated policies within a season and preserves their settings", () => {
    const first = versionRankingPolicy(settings, audit, null);
    const updated = versionRankingPolicy(
      { ...settings, minimumRounds: 4, windowSize: 10 },
      { ...audit, createdAt: asOf },
      first,
    );
    expect(first).toMatchObject({
      version: 1,
      minimumRounds: 5,
      windowSize: 5,
    });
    expect(updated).toMatchObject({
      version: 2,
      minimumRounds: 4,
      windowSize: 10,
    });
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.eligibleKinds)).toBe(true);
    for (const patch of [
      { eligibleKinds: ["practice"] },
      { eligibleKinds: ["tournament", "tournament"] },
      { eligibleKinds: [] },
      { length: 9 },
      { windowSize: 31 },
      { minimumRounds: 6 },
      { tieDecimals: 2 },
      { version: 0 },
    ]) {
      expect(
        rankingPolicySchema.safeParse({ ...first, ...patch }).success,
      ).toBe(false);
    }
    expect(() =>
      versionRankingPolicy(
        { ...settings, seasonId: "a-new-season" },
        audit,
        first,
      ),
    ).toThrow("belongs to one season");
  });
});

describe("coach rankings", () => {
  it("uses the latest eligible window and compares same-day rounds by sequence and ID", () => {
    const policy = versionRankingPolicy(settings, audit, null);
    const oct = fixture("old-low-score", player, 71, {
      playedOn: "2026-10-01",
    });
    const prior = fixture("z-low-sequence", player, 60, {
      playedOn: "2026-11-22",
    });
    const firstOnDay = fixture("a-tied-sequence", player, 81, {
      playedOn: "2026-11-22",
      sequence: 2,
    });
    const lastOnDay = fixture("b-tied-sequence", player, 83, {
      playedOn: "2026-11-22",
      sequence: 2,
    });
    const last = [
      fixture("nov23", player, 80, { playedOn: "2026-11-23" }),
      fixture("nov25", player, 84, { playedOn: "2026-11-25" }),
      fixture("nov27", player, 85, { playedOn: "2026-11-27" }),
      fixture("nov28", player, 86, { playedOn: "2026-11-28" }),
    ];
    const data = source([oct, ...last, lastOnDay, prior, firstOnDay]);
    const result = rankSeason(season, policy, data);
    expect(result.entries).toMatchObject([
      {
        playerId: player,
        metricTenths: 836,
        rank: 1,
        eligibleRounds: 8,
        roundsUsed: [...last]
          .reverse()
          .map(({ slot }) => slot.id)
          .concat(lastOnDay.slot.id),
      },
    ]);
    expect(
      rankSeason(season, policy, {
        ...data,
        rounds: [...data.rounds].reverse(),
      }),
    ).toEqual(result);
  });

  it("excludes unsupported, pending and cancelled results and separates missing ratings", () => {
    const policy = versionRankingPolicy(
      {
        ...settings,
        eligibleKinds: ["tournament"],
        metric: "normalizedMean",
        minimumRounds: 1,
      },
      audit,
      null,
    );
    const valid = fixture("eligible", player, 76);
    const duplicate = fixture("duplicate", player, 68);
    const unavailable = fixture("unavailable", player, 66);
    const missingRating = fixture("unrated", player, 74, {
      courseRatingTenths: null,
      slopeRating: null,
    });
    const data = source(
      [
        valid,
        duplicate,
        {
          ...duplicate,
          slot: {
            ...duplicate.slot,
            result: { ...duplicate.slot.result, grossScore: 69 },
          },
        },
        { ...unavailable, slot: { ...unavailable.slot, eventSequence: 2 } },
        missingRating,
        fixture("qualifier", player, 69, { kind: "qualifier" }),
        fixture("nine", player, 33, { length: 9 }),
        fixture("former", "former", 63),
        fixture("pending", player, null, { outcome: "pending" }),
        fixture("dq", player, null, { outcome: "dq" }),
        fixture("wd", player, null, { outcome: "wd" }),
        fixture("dns", player, null, { outcome: "dns" }),
        fixture("cancel-event", player, 62, { eventStatus: "cancelled" }),
        fixture("cancel-setup", player, 64, { roundStatus: "cancelled" }),
        fixture("cancel-result", player, null, { outcome: "cancelled" }),
        fixture("outside-season", player, 65, { playedOn: "2026-12-01" }),
        fixture("after-cutoff", player, 65, { resultUpdatedAt: asOf + 1 }),
      ],
      defaultRoster,
      [practice()],
    );
    const ranked = rankSeason(season, policy, data);
    expect(ranked.entries).toMatchObject([
      { metricTenths: 20, eligibleRounds: 1, roundsUsed: [valid.slot.id] },
    ]);
    expect(ranked.excluded).toEqual({
      duplicateSlots: 1,
      inactivePlayer: 1,
      wrongLength: 1,
      outsideCutoff: 2,
      unavailable: 1,
      pending: 1,
      cancelled: 3,
      nonCompleted: 3,
      missingRating: 1,
    });
    const gross = rankSeason(season, { ...policy, metric: "grossMean" }, data);
    expect(gross.entries).toMatchObject([
      { metricTenths: 750, eligibleRounds: 2 },
    ]);
    expect(gross.excluded.missingRating).toBe(0);
  });

  it("ranks displayed tenths with exact halfway rounding and stable shared ranks", () => {
    const policy = versionRankingPolicy(
      { ...settings, metric: "normalizedMean", minimumRounds: 2 },
      audit,
      null,
    );
    const roster = [
      { uid: "bravo", displayName: "Bravo", group: "jv", active: true },
      { uid: "alpha-b", displayName: "ALPHA", group: "varsity", active: true },
      { uid: "alpha-a", displayName: "Alpha", group: "varsity", active: true },
      { uid: "even", displayName: "Even", group: "varsity", active: true },
      { uid: "half", displayName: "Half", group: "jv", active: true },
      { uid: "new", displayName: "New", group: "jv", active: true },
    ] as const;
    const values = [
      ["alpha-a", [-1, 0]],
      ["alpha-b", [-2, 1]],
      ["bravo", [-1, 0]],
      ["even", [0, 0]],
      ["half", [1, 0]],
      ["new", [-20]],
    ] as const;
    const fixtures = values.flatMap(([uid, scores]) =>
      scores.map((tenths, index) =>
        fixture(`${uid}-${index}`, uid, 72, {
          courseRatingTenths: 720 - tenths,
          slopeRating: 113,
        }),
      ),
    );
    const data = source(fixtures, roster);
    const result = rankSeason(season, policy, data);
    expect(
      result.entries.map((entry) => [
        entry.playerId,
        entry.metricTenths,
        entry.rank,
        entry.provisional,
      ]),
    ).toEqual([
      ["alpha-a", -1, 1, false],
      ["alpha-b", -1, 1, false],
      ["bravo", -1, 1, false],
      ["even", 0, 4, false],
      ["half", 1, 5, false],
      ["new", null, null, true],
    ]);
    expect(result).toMatchObject({ rankedCount: 5, provisionalCount: 1, asOf });
    const groups = rankSeason(
      season,
      { ...policy, groupMode: "currentGroup" },
      data,
    );
    expect(
      groups.entries.find((entry) => entry.playerId === "half")?.rank,
    ).toBe(2);
    expect(
      groups.entries.find((entry) => entry.playerId === "even")?.rank,
    ).toBe(3);
  });

  it("uses the official score and played tees even when the player reports a different total", () => {
    const policy = versionRankingPolicy(
      { ...settings, metric: "normalizedMean", minimumRounds: 1 },
      audit,
      null,
    );
    const other = {
      ...defaultRoster[0],
      uid: "another",
      displayName: "Another Player",
    };
    const rated = fixture("higher-rating", player, 76, { reportedGross: 65 });
    expect(rated.slot.supplemental.status).toBe("mismatch");
    const data = source(
      [
        rated,
        fixture("lower-rating", other.uid, 74, {
          courseRatingTenths: 700,
          slopeRating: 115,
        }),
      ],
      [defaultRoster[0], other],
    );
    expect(rankSeason(season, policy, data).entries).toMatchObject([
      { playerId: player, metricTenths: 20, rank: 1 },
      { playerId: other.uid, metricTenths: 39, rank: 2 },
    ]);
    expect(
      rankSeason(season, { ...policy, metric: "grossMean" }, data).entries,
    ).toMatchObject([
      { playerId: other.uid, metricTenths: 740, rank: 1 },
      { playerId: player, metricTenths: 760, rank: 2 },
    ]);
  });
});

it("loads every source page and invalidates review when the official records change", async () => {
  vi.stubGlobal("crypto", webcrypto);
  try {
    const first = fixture("preview-first", player, 76);
    const pending = fixture("preview-pending", player, null, {
      outcome: "pending",
    });
    const other = {
      ...defaultRoster[0],
      uid: "other-preview",
      displayName: "Another Player",
    };
    const policy = versionRankingPolicy(
      { ...settings, eligibleKinds: ["tournament"], minimumRounds: 1 },
      audit,
      null,
    );
    const team = {
      ...audit,
      name: "Fictional team",
      timezone: "America/Chicago",
      activeSeasonId: season.id,
      activePolicyId: null,
      rankingVisibility: "coachOnly",
      updatedAt: stamp,
    } as const;
    let posted = first.slot;
    let invalidCount = 0;
    const options: Parameters<typeof loadRankingPreview>[0] = {
      policy,
      visibility: "ownOnly",
      now: () => new Date(asOf),
      identity: {
        async getTeamContext() {
          return {
            team,
            season: {
              ...audit,
              name: "Fall",
              status: "active",
              startsOn: season.startsOn,
              endsOn: season.endsOn,
              updatedAt: stamp,
            },
          };
        },
        async listRoster(cursor) {
          return {
            entries: [
              {
                ...(cursor === null ? defaultRoster[0] : other),
                ...audit,
                updatedAt: stamp,
              },
            ],
            nextCursor: cursor === null ? player : null,
          };
        },
      },
      events: {
        async listEvents() {
          return {
            records: [first.event, pending.event],
            invalidCount: 0,
            nextCursor: null,
          };
        },
        async listRounds(id) {
          return {
            records: [id === first.event.id ? first.round : pending.round],
            invalidCount: 0,
            nextCursor: null,
          };
        },
        async getRoundEntries(id) {
          return {
            ...audit,
            updatedAt: stamp,
            confirmedAt: stamp,
            confirmedBy: coach,
            expectedPlayerIds:
              id === first.round.id ? [player, other.uid] : [player],
          };
        },
      },
      official: {
        async listOfficialRounds(_season, _kind, _player, cursor) {
          return cursor === null
            ? {
                records: [pending.slot],
                invalidCount: 0,
                nextCursor: {
                  playedOn: pending.slot.playedOn,
                  id: pending.slot.id,
                },
              }
            : { records: [posted], invalidCount, nextCursor: null };
        },
      },
    };
    const initial = await loadRankingPreview(options);
    expect(initial).toMatchObject({
      missingSlots: 1,
      unreadable: 0,
      activePlayers: 2,
      ranking: { rankedCount: 1, excluded: { pending: 1 } },
    });
    expect(previewReadiness(initial, false, false)).toBe("reviewRequired");
    expect(previewReadiness(initial, false, true)).toBe("ready");
    const same = await loadRankingPreview({
      ...options,
      now: () => new Date(asOf + 1000),
    });
    expect(same.sourceFingerprint).toBe(initial.sourceFingerprint);
    const nextDay = await loadRankingPreview({
      ...options,
      now: () => new Date(asOf + 24 * 60 * 60 * 1000),
    });
    expect(nextDay.sourceFingerprint).toBe(initial.sourceFingerprint);
    posted = {
      ...posted,
      resultRevision: 2,
      result: { ...posted.result, grossScore: 75 },
    };
    const changed = await loadRankingPreview(options);
    expect(changed.sourceFingerprint).not.toBe(initial.sourceFingerprint);
    expect(
      previewReadiness(
        initial,
        changed.sourceFingerprint !== initial.sourceFingerprint,
        true,
      ),
    ).toBe("stale");
    invalidCount = 1;
    const incomplete = await loadRankingPreview(options);
    expect(incomplete.unreadable).toBe(1);
    expect(previewReadiness(incomplete, false, true)).toBe("unreadable");
  } finally {
    vi.unstubAllGlobals();
  }
});
