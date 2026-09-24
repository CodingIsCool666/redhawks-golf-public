import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { expect, it, vi } from "vitest";
import {
  demoTeamId,
  type IdentityRepository,
} from "../../src/application/identity/repository";
import type { RosterEntry } from "../../src/domain/identity/schemas";
import { CoachMembers } from "../../src/features/identity/CoachMembers";

const player: RosterEntry = {
  uid: "fictional-player",
  displayName: "Sample Golfer",
  group: "varsity",
  active: true,
  schemaVersion: 1,
  createdBy: "coach",
  createdAt: 1,
  updatedAt: 1,
};
const other = { ...player, uid: "other", displayName: "Other Golfer" };
const rosterKey = ["identity", demoTeamId, "coach", "roster"];
const first = { entries: [other], nextCursor: "next" };
const second = { entries: [player], nextCursor: null };

async function requestRevocation() {
  let resolveWrite!: () => void;
  let rejectWrite!: (error: Error) => void;
  const write = new Promise<void>((resolve, reject) => {
    resolveWrite = resolve;
    rejectWrite = reject;
  });
  let refresh!: () => void;
  const read = new Promise<void>((resolve) => {
    refresh = resolve;
  });
  const revokePlayer = vi.fn<IdentityRepository["revokePlayer"]>(() => write);
  const listRoster = vi
    .fn<IdentityRepository["listRoster"]>()
    .mockResolvedValueOnce(first)
    .mockResolvedValueOnce(second)
    .mockImplementation(async (cursor) => {
      await read;
      return cursor
        ? {
            entries: [
              { ...player, active: false, displayName: "Refreshed Golfer" },
            ],
            nextCursor: null,
          }
        : first;
    });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <CoachMembers
        uid="coach"
        repository={{
          listInvitations: async () => ({ entries: [], nextCursor: null }),
          invitePlayers: vi.fn(),
          withdrawInvitation: vi.fn(),
          listRoster,
          revokePlayer,
          reviewRequest: vi.fn(),
          listRequests: async () => ({
            entries: [
              {
                uid: player.uid,
                displayName: player.displayName,
                schemaVersion: 1,
                createdBy: player.uid,
                createdAt: 1,
                updatedAt: 2,
                status: "approved",
                decidedBy: "coach",
                decidedAt: 2,
              },
            ],
            nextCursor: null,
          }),
        }}
      />
    </QueryClientProvider>,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Load more players" }),
  );
  fireEvent.click(
    await screen.findByRole("button", {
      name: "Revoke access for Sample Golfer",
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Confirm revocation" }));
  await waitFor(() =>
    expect(revokePlayer).toHaveBeenCalledWith("coach", player.uid),
  );
  return { client, view, resolveWrite, rejectWrite, refresh, listRoster };
}

it("shows only a confirmed revocation while a slow roster refresh is outstanding", async () => {
  const { client, resolveWrite, refresh, listRoster } =
    await requestRevocation();
  const untouchedKey = ["identity", demoTeamId, "another-coach", "roster"];
  const untouched = { pages: [first, second], pageParams: [null, "next"] };
  client.setQueryData(untouchedKey, untouched);
  expect(screen.getByRole("status")).toHaveTextContent("Revoking access…");
  expect(screen.queryByText("Access revoked")).toBeNull();
  resolveWrite();
  await waitFor(() => expect(listRoster).toHaveBeenCalledTimes(3));
  const roster = within(screen.getByRole("region", { name: "Roster" }));
  expect(await roster.findByText("Access revoked")).toBeVisible();
  expect(
    roster.getByRole("button", { name: "Reopen request for Sample Golfer" }),
  ).toBeDisabled();
  expect(screen.getByRole("status")).toHaveTextContent(
    "Access revoked. Refreshing the roster…",
  );
  expect(
    roster.getByRole("button", { name: "Revoke access for Other Golfer" }),
  ).toBeDisabled();
  expect(client.getQueryData(rosterKey)).toEqual({
    pages: [first, { ...second, entries: [{ ...player, active: false }] }],
    pageParams: [null, "next"],
  });
  expect(client.getQueryData(untouchedKey)).toEqual(untouched);
  refresh();
  expect(await roster.findByText("Refreshed Golfer")).toBeVisible();
  await waitFor(() =>
    expect(
      roster.getByRole("button", {
        name: "Reopen request for Refreshed Golfer",
      }),
    ).toBeEnabled(),
  );
  expect(roster.getByText("Access revoked")).toBeVisible();
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled(),
  );
});

it("keeps access unchanged when the transaction is rejected", async () => {
  const { rejectWrite, listRoster } = await requestRevocation();
  rejectWrite(new Error("Commit rejected"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Access couldn’t be updated",
  );
  expect(screen.queryByText("Access revoked")).toBeNull();
  expect(
    screen.getByRole("button", { name: "Confirm revocation" }),
  ).toBeEnabled();
  expect(listRoster).toHaveBeenCalledTimes(2);
});

it("does not recreate a cleared coach roster on late acknowledgement", async () => {
  const { client, view, resolveWrite } = await requestRevocation();
  view.unmount();
  client.clear();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  resolveWrite();
  await waitFor(() => expect(invalidate).toHaveBeenCalled());
  expect(client.getQueryData(rosterKey)).toBeUndefined();
});
