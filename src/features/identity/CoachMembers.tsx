import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { demoTeamId } from "../../application/identity/repository";
import type { IdentityRepository } from "../../application/identity/repository";

import { CoachInvitations } from "./CoachInvitations";
const labels = {
  pending: "Pending",
  approved: "Approved",
  denied: "Declined",
  cancelled: "Cancelled",
  reset: "Reopened",
};
const groups = { varsity: "Varsity", jv: "JV", unassigned: "Unassigned" };
type AccessAction = "approved" | "denied" | "reset" | "revoke";

export function CoachMembers({
  uid,
  repository,
}: {
  uid: string;
  repository: Pick<
    IdentityRepository,
    | "listInvitations"
    | "invitePlayers"
    | "withdrawInvitation"
    | "listRoster"
    | "listRequests"
    | "reviewRequest"
    | "revokePlayer"
  >;
}) {
  const queryClient = useQueryClient();
  const [confirmRevoke, setConfirmRevoke] = useState<string | null>(null);
  const scope = ["identity", demoTeamId, uid];
  const requests = useInfiniteQuery({
    queryKey: [...scope, "joinRequests"],
    refetchOnMount: "always",
    queryFn: ({ pageParam }) => repository.listRequests(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const rosterKey = [...scope, "roster"];
  const roster = useInfiniteQuery({
    queryKey: rosterKey,
    queryFn: ({ pageParam }) => repository.listRoster(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const update = useMutation({
    mutationFn: ({
      uid: player,
      action,
    }: {
      uid: string;
      action: AccessAction;
    }) =>
      action === "revoke"
        ? repository.revokePlayer(uid, player)
        : repository.reviewRequest(uid, player, action),
    onSuccess: async (_, { action, uid: playerId }) => {
      // The transaction has committed. Reflect the confirmed change while
      // the server refreshes the roster, without recreating a cleared cache.
      if (action === "revoke") {
        queryClient.setQueryData<typeof roster.data>(
          rosterKey,
          (current) =>
            current && {
              ...current,
              pages: current.pages.map((page) => ({
                ...page,
                entries: page.entries.map((entry) =>
                  entry.uid === playerId ? { ...entry, active: false } : entry,
                ),
              })),
            },
        );
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: scope }),
        queryClient.invalidateQueries({
          queryKey: ["rankings", demoTeamId, uid],
        }),
      ]);
    },
  });

  const applicants = requests.data?.pages.flatMap((page) => page.entries) ?? [];
  const players = roster.data?.pages.flatMap((page) => page.entries) ?? [];
  const showRequest = applicants.filter(
    (request) => request.status === "pending" || request.status === "denied",
  );
  const rerun = () => {
    void queryClient.invalidateQueries({ queryKey: [...scope, "invitations"] });
    void requests.refetch();
    void roster.refetch();
  };

  return (
    <>
      <div className="page-heading">
        <h1>Team access</h1>
        <button
          className="button button-secondary access-refresh"
          aria-label="Refresh"
          title="Refresh"
          type="button"
          onClick={rerun}
          disabled={
            requests.isFetching || roster.isFetching || update.isPending
          }
        >
          <RefreshCw size={16} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>
      {update.isPending && update.variables.action === "revoke" && (
        <p className="access-result" role="status">
          {players.some(
            (player) => player.uid === update.variables.uid && !player.active,
          )
            ? "Access revoked. Refreshing the roster…"
            : "Revoking access…"}
        </p>
      )}
      {update.isError && (
        <p className="identity-error access-result" role="alert">
          Access couldn’t be updated. Refresh and try again.
        </p>
      )}
      {update.isSuccess && (
        <p className="access-result" role="status">
          {update.variables.action === "reset"
            ? "Request reopened. Add a new invitation so the player can apply."
            : "Team access updated."}
        </p>
      )}
      <CoachInvitations uid={uid} repository={repository} />
      <div className="access-grid">
        <section className="panel" aria-labelledby="join-requests-heading">
          <div className="panel-heading">
            <h2 id="join-requests-heading">Join requests</h2>
          </div>
          {requests.isPending ? (
            <p className="panel-empty" role="status">
              Loading requests…
            </p>
          ) : requests.isError ? (
            <p className="panel-empty" role="alert">
              Requests couldn’t be loaded. Try refreshing.
            </p>
          ) : showRequest.length === 0 ? (
            <p className="panel-empty">
              No pending or declined requests on this page.
            </p>
          ) : (
            <ul className="access-list">
              {showRequest.map((request) => (
                <li className="access-row" key={request.uid}>
                  <div>
                    <strong>{request.displayName}</strong>
                    <p className="muted">
                      {request.status === "pending" && !request.inviteId
                        ? "Previous request · Decline and reopen, then invite again"
                        : labels[request.status]}
                    </p>
                  </div>
                  <div className="access-row-actions">
                    {request.status === "pending" ? (
                      <>
                        <button
                          className="button button-primary"
                          aria-label={"Approve " + request.displayName}
                          disabled={update.isPending || !request.inviteId}
                          onClick={() =>
                            update.mutate({
                              uid: request.uid,
                              action: "approved",
                            })
                          }
                        >
                          Approve
                        </button>
                        <button
                          className="button button-secondary"
                          aria-label={"Decline " + request.displayName}
                          disabled={update.isPending}
                          onClick={() =>
                            update.mutate({
                              uid: request.uid,
                              action: "denied",
                            })
                          }
                        >
                          Decline
                        </button>
                      </>
                    ) : (
                      <button
                        className="button button-secondary"
                        aria-label={"Reopen request for " + request.displayName}
                        disabled={update.isPending}
                        onClick={() =>
                          update.mutate({ uid: request.uid, action: "reset" })
                        }
                      >
                        Reopen
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {requests.hasNextPage && (
            <button
              className="text-link access-more"
              type="button"
              disabled={requests.isFetchingNextPage}
              onClick={() => void requests.fetchNextPage()}
            >
              Load more requests
            </button>
          )}
        </section>
        <section className="panel" aria-labelledby="team-roster-heading">
          <div className="panel-heading">
            <h2 id="team-roster-heading">Roster</h2>
          </div>
          {roster.isPending ? (
            <p className="panel-empty" role="status">
              Loading roster…
            </p>
          ) : roster.isError ? (
            <p className="panel-empty" role="alert">
              The roster couldn’t be loaded. Try refreshing.
            </p>
          ) : players.length === 0 ? (
            <p className="panel-empty">Approved players will appear here.</p>
          ) : (
            <ul className="access-list">
              {players.map((player) => {
                const request = applicants.find(
                  (item) => item.uid === player.uid,
                );
                const canReopen =
                  !player.active && request?.status === "approved";
                return (
                  <li className="access-row" key={player.uid}>
                    <div>
                      <strong>{player.displayName}</strong>
                      <p className="muted">
                        {player.active
                          ? groups[player.group]
                          : "Access revoked"}
                      </p>
                    </div>
                    {player.active ? (
                      confirmRevoke === player.uid ? (
                        <div className="access-revoke-review">
                          <p className="muted" id="revoke-ranking-note">
                            Any current ranking is withdrawn with this
                            revocation.
                          </p>
                          <div className="access-row-actions">
                            <button
                              className="button button-primary"
                              aria-describedby="revoke-ranking-note"
                              disabled={update.isPending}
                              onClick={() =>
                                update.mutate(
                                  { uid: player.uid, action: "revoke" },
                                  { onSuccess: () => setConfirmRevoke(null) },
                                )
                              }
                            >
                              Confirm revocation
                            </button>
                            <button
                              className="button button-secondary"
                              disabled={update.isPending}
                              onClick={() => setConfirmRevoke(null)}
                            >
                              Keep access
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          className="button button-secondary access-revoke"
                          aria-label={"Revoke access for " + player.displayName}
                          disabled={update.isPending}
                          onClick={() => setConfirmRevoke(player.uid)}
                        >
                          Revoke access
                        </button>
                      )
                    ) : (
                      canReopen && (
                        <button
                          className="button button-secondary"
                          aria-label={
                            "Reopen request for " + player.displayName
                          }
                          disabled={update.isPending}
                          onClick={() =>
                            update.mutate({ uid: player.uid, action: "reset" })
                          }
                        >
                          Reopen request
                        </button>
                      )
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {roster.hasNextPage && (
            <button
              className="text-link access-more"
              type="button"
              disabled={roster.isFetchingNextPage}
              onClick={() => void roster.fetchNextPage()}
            >
              Load more players
            </button>
          )}
        </section>
      </div>
    </>
  );
}
