import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type {
  PlayerRanking,
  PlayerRankingReader,
} from "../../src/application/golf/playerRanking";
import type { RankingAudienceEntry } from "../../src/domain/golf/rankingPublication";
import { PlayerSeasonRanking } from "../../src/features/rankings/PlayerSeasonRanking";

const playerId = "fixture-player";
const ranked: RankingAudienceEntry = {
  playerId,
  displayName: "Sample Player",
  rank: 1,
  provisional: false,
  eligibleRounds: 7,
  roundsUsed: 5,
  metricTenths: 23,
  group: null,
};

function shared(
  visibility: "team" | "ownOnly",
  entries: RankingAudienceEntry[],
): PlayerRanking {
  return {
    status: "shared",
    sharing: {
      visibility,
      computedAt: Date.parse("2026-11-19T18:00:00Z"),
      policy: {
        metric: "normalizedMean",
        minimumRounds: 3,
        eligibleKinds: ["qualifier"],
        windowSize: 5,
      },
    },
    publishedAt: Date.parse("2026-11-19T19:00:00Z"),
    entries,
  };
}

function openRanking(
  result: PlayerRanking,
  reader: PlayerRankingReader = { loadPlayerRanking: async () => result },
) {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <PlayerSeasonRanking
        uid={playerId}
        seasonId="fictional-season"
        visibility={
          result.status === "shared" ? result.sharing.visibility : "coachOnly"
        }
        timeZone="America/Chicago"
        reader={reader}
      />
    </QueryClientProvider>,
  );
}

it("shows published rank, scoring policy and selected round count with the team table", async () => {
  openRanking(
    shared("team", [
      ranked,
      {
        ...ranked,
        playerId: "fixture-teammate",
        displayName: "Sample Teammate",
        rank: 2,
        metricTenths: 31,
      },
    ]),
  );
  const region = screen.getByRole("region", { name: "Season ranking" });
  await within(region).findByText("5 of 7 eligible rounds used");
  expect(within(region).getByText("2.3", { selector: "p" })).toBeVisible();
  expect(within(region).getByText(/18-hole qualifier results/)).toBeVisible();
  expect(
    region.querySelector('time[datetime="2026-11-19T18:00:00.000Z"]'),
  ).toBeVisible();
  expect(
    region.querySelector('time[datetime="2026-11-19T19:00:00.000Z"]'),
  ).toBeVisible();
  const summary = within(region).getByText("Team standings");
  expect(summary.closest("details")).not.toHaveAttribute("open");
  fireEvent.click(summary);
  const table = within(region).getByRole("table", {
    name: "Current published team standings",
  });
  expect(
    within(table).getByRole("rowheader", { name: "Sample Player You" }),
  ).toBeVisible();
  expect(
    within(table).getByRole("rowheader", { name: "Sample Teammate" }),
  ).toBeVisible();
});

it("explains a private provisional standing without a team disclosure", async () => {
  openRanking(
    shared("ownOnly", [
      {
        ...ranked,
        provisional: true,
        rank: null,
        eligibleRounds: 2,
        roundsUsed: 2,
        metricTenths: null,
      },
    ]),
  );
  expect(await screen.findByText("Provisional")).toBeVisible();
  expect(screen.getByText("1 more to rank")).toBeVisible();
  expect(screen.getByText("2 of 3 qualifying rounds")).toBeVisible();
  expect(screen.queryByText("Team standings")).toBeNull();
  expect(screen.queryByText("Normalized mean")).toBeNull();
});

it("marks an own-only publication without a personal entry as a dated snapshot", async () => {
  openRanking(shared("ownOnly", []));
  expect(await screen.findByText(/Your entry can appear/)).toBeVisible();
  expect(screen.getByText(/As of/)).toBeVisible();
  expect(screen.queryByText("Your rank")).toBeNull();
  expect(screen.queryByText("Team standings")).toBeNull();
});

it.each([
  ["coachOnly", "Season standings are visible to coaches."],
  [
    "unpublished",
    "Season standings appear here after your coach publishes them.",
  ],
  ["legacy", "Ask your coach to update this season’s publication."],
] as const)("shows a distinct %s ranking state", async (status, message) => {
  openRanking({ status });
  expect(await screen.findByText(message)).toBeVisible();
  expect(screen.queryByText("Your rank")).toBeNull();
});

it("reports an unreadable snapshot and retries the same scoped request", async () => {
  const result = shared("ownOnly", [ranked]);
  const loadPlayerRanking = vi
    .fn<PlayerRankingReader["loadPlayerRanking"]>()
    .mockRejectedValueOnce(new Error("Fixture connection failure"))
    .mockResolvedValueOnce(result);
  openRanking(result, { loadPlayerRanking });
  expect(screen.getByRole("status")).toHaveTextContent("Checking standings");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Season standings couldn’t be loaded.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Normalized mean")).toBeVisible();
  expect(loadPlayerRanking.mock.calls).toEqual([
    ["fictional-season", playerId, "ownOnly"],
    ["fictional-season", playerId, "ownOnly"],
  ]);
});
