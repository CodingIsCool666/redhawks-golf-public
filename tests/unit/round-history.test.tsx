import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import type { SeasonEntry } from "../../src/application/identity/repository";
import { PlayerRoundHistory } from "../../src/features/practice/PlayerRoundHistory";
import { RoundHistoryLink } from "../../src/features/practice/RoundHistoryLink";

const active: SeasonEntry = {
  id: "fall",
  season: {
    schemaVersion: 1,
    createdAt: 0,
    updatedAt: 0,
    createdBy: "fixture-coach",
    name: "Fall",
    startsOn: "2026-08-01",
    endsOn: "2026-12-31",
    status: "active",
  },
};
const spring: SeasonEntry = {
  id: "spring",
  season: {
    ...active.season,
    name: "Spring",
    startsOn: "2026-01-01",
    endsOn: "2026-05-31",
    status: "archived",
  },
};

function showHistory(
  search: string,
  listSeasons = vi.fn(async () => [active, spring]),
) {
  const empty = { records: [], invalidCount: 0, nextCursor: null };
  const listPractice = vi.fn().mockResolvedValue(empty);
  const listPlayerSlots = vi.fn().mockResolvedValue(empty);
  const listOfficialRounds = vi.fn().mockResolvedValue(empty);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/player/rounds" + search]}>
        <PlayerRoundHistory
          uid="fixture-player"
          active={active}
          identity={{ listSeasons }}
          practice={{
            listPractice,
            getPractice: vi.fn(),
            savePractice: vi.fn(),
            removePractice: vi.fn(),
          }}
          official={{
            listPlayerSlots,
            listOfficialRounds,
            getAssignedRound: vi.fn(),
            saveDetail: vi.fn(),
            confirmResult: vi.fn(),
            correctResult: vi.fn(),
            getCorrectionReceipt: vi.fn(),
            listCorrections: vi.fn(),
          }}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { listSeasons, listPractice, listPlayerSlots, listOfficialRounds };
}

it("keeps the active history usable when opening earlier seasons fails", async () => {
  const calendar = vi
    .fn(async () => [active, spring])
    .mockRejectedValueOnce(new Error("Unavailable calendar"));
  const { listPractice, listPlayerSlots } = showHistory("", calendar);
  expect(
    await screen.findByText("No practice rounds saved this season."),
  ).toBeVisible();
  expect(calendar).not.toHaveBeenCalled();
  expect(listPractice).toHaveBeenCalledWith("fall", "fixture-player", null);
  expect(listPlayerSlots).toHaveBeenCalledWith("fixture-player", "fall", null);
  fireEvent.click(screen.getByRole("button", { name: /Filter rounds/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Earlier seasons couldn’t be checked",
  );
  expect(screen.getByRole("region", { name: "Saved rounds" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(
    await screen.findByRole("option", { name: "Spring" }),
  ).toBeInTheDocument();
});

it("rejects an unlisted season before reading personal results", async () => {
  const { listPractice, listPlayerSlots, listOfficialRounds } = showHistory(
    "?season=outside-calendar",
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "That season is unavailable",
  );
  expect(listPractice).not.toHaveBeenCalled();
  expect(listPlayerSlots).not.toHaveBeenCalled();
  expect(listOfficialRounds).not.toHaveBeenCalled();
});

it("keeps both changes when a player selects type and season in quick succession", async () => {
  const { listPractice } = showHistory("");
  fireEvent.click(screen.getByRole("button", { name: /Filter rounds/ }));
  await screen.findByRole("option", { name: "Spring" });
  const kind = screen.getByRole("combobox", { name: "Round type" });
  const season = screen.getByRole("combobox", { name: "Season" });
  await act(async () => {
    fireEvent.change(kind, { target: { value: "practice" } });
    fireEvent.change(season, { target: { value: "spring" } });
  });
  expect(await screen.findByText(/Read-only season/)).toBeVisible();
  expect(kind).toHaveValue("practice");
  expect(season).toHaveValue("spring");
  expect(listPractice).toHaveBeenLastCalledWith(
    "spring",
    "fixture-player",
    null,
  );
  expect(
    screen.queryByRole("region", { name: "Assigned rounds" }),
  ).not.toBeInTheDocument();
});

it("scopes an archive link to the signed-in player and the requested official kind", async () => {
  const { listPractice, listPlayerSlots, listOfficialRounds } = showHistory(
    "?type=qualifier&season=spring&playerId=another-player",
  );
  expect(
    await screen.findByText("No qualifier rounds assigned this season."),
  ).toBeVisible();
  expect(listOfficialRounds).toHaveBeenCalledWith(
    "spring",
    "qualifier",
    "fixture-player",
    null,
  );
  expect(listPractice).not.toHaveBeenCalled();
  expect(listPlayerSlots).not.toHaveBeenCalled();
});

it("only carries recognized list filters back from a scorecard", () => {
  render(
    <MemoryRouter
      initialEntries={[
        "/player/rounds/card?type=practice&season=invalid%2Fid&playerId=unrelated",
      ]}
    >
      <RoundHistoryLink />
    </MemoryRouter>,
  );
  expect(screen.getByRole("link", { name: "Rounds" })).toHaveAttribute(
    "href",
    "/player/rounds?type=practice",
  );
});
