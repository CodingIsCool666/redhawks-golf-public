import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, UserPlus } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import {
  demoTeamId,
  InvitationError,
  type IdentityRepository,
} from "../../application/identity/repository";
import type { Invitation } from "../../domain/identity/schemas";
import {
  invitationKey,
  parseInvitations,
  rosterRows,
} from "../../domain/identity/invitations";
import "./coachInvitations.css";

type Access = Pick<
  IdentityRepository,
  "listInvitations" | "invitePlayers" | "withdrawInvitation"
>;

export function CoachInvitations({
  uid,
  repository,
}: {
  uid: string;
  repository: Access;
}) {
  const cache = useQueryClient();
  const key = ["identity", demoTeamId, uid, "invitations"];
  const invites = useInfiniteQuery({
    queryKey: key,
    refetchOnMount: "always",
    queryFn: ({ pageParam }) => repository.listInvitations(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const waiting = invites.data?.pages.flatMap((page) => page.entries) ?? [];
  const [open, setOpen] = useState(false);
  const [bulk, setBulk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const [withdraw, setWithdraw] = useState<Invitation | null>(null);

  async function save(write: () => Promise<void>, success: string) {
    setError("");
    setMessage("");
    setBusy(true);
    try {
      if (!navigator.onLine)
        throw new InvitationError("Connect to the internet and try again.");
      await write();
      setMessage(success);
      setOpen(false);
      setBulk(false);
      setWithdraw(null);
      await cache.invalidateQueries({
        queryKey: ["identity", demoTeamId, uid],
      });
    } catch (e) {
      setError(
        e instanceof InvitationError
          ? e.message
          : "Couldn’t confirm this change. Refresh team access and try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    let rows;
    try {
      rows = parseInvitations(
        bulk
          ? rosterRows(String(form.get("roster")))
          : [
              {
                displayName: String(form.get("player")),
                email: String(form.get("email")),
              },
            ],
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Check your entries.");
      return;
    }
    void save(
      async () => {
        const entries = await Promise.all(
          rows.map(async (row) => ({
            displayName: row.displayName,
            inviteId: await invitationKey(row.email),
          })),
        );
        await repository.invitePlayers(uid, entries);
      },
      rows.length === 1
        ? "Invitation saved. Share the signup link with the player."
        : `${rows.length} invitations saved. Share the signup link with your players.`,
    );
  }
  async function copy() {
    const url = new URL("/register", window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setError("");
    } catch {
      setError("Copy this signup link to share it with your players: " + url);
    }
  }

  return (
    <section
      className="panel invite-panel"
      aria-labelledby="invitations-heading"
    >
      <div className="invite-heading">
        <div>
          <h2 id="invitations-heading">Player invitations</h2>
          <p className="muted">
            Invite by email address, then approve each verified player below.
          </p>
        </div>
        <div className="access-row-actions">
          {!open && (
            <button
              type="button"
              className="button button-primary"
              aria-expanded={open}
              disabled={busy}
              onClick={() => {
                setOpen(true);
                setWithdraw(null);
                setError("");
                setMessage("");
                setCopied(false);
              }}
            >
              <UserPlus size={17} aria-hidden="true" />
              Invite players
            </button>
          )}
          <button
            type="button"
            className="button button-secondary"
            onClick={() => void copy()}
          >
            {copied ? (
              <Check size={17} aria-hidden="true" />
            ) : (
              <Copy size={17} aria-hidden="true" />
            )}
            {copied ? "Link copied" : "Copy signup link"}
          </button>
        </div>
      </div>
      {open && (
        <form className="invite-form" onSubmit={invite} autoComplete="off">
          <fieldset disabled={busy}>
            <legend>Who would you like to invite?</legend>
            <div className="invite-mode">
              <button
                type="button"
                aria-pressed={!bulk}
                onClick={() => {
                  setBulk(false);
                  setError("");
                }}
              >
                One player
              </button>
              <button
                type="button"
                aria-pressed={bulk}
                onClick={() => {
                  setBulk(true);
                  setError("");
                }}
              >
                Paste roster
              </button>
            </div>
            <div className="invite-fields" hidden={bulk}>
              <label>
                Player name
                <input
                  name="player"
                  required={!bulk}
                  disabled={bulk}
                  maxLength={80}
                />
              </label>
              <label>
                Player email
                <input
                  type="email"
                  name="email"
                  required={!bulk}
                  disabled={bulk}
                  maxLength={254}
                  autoCapitalize="none"
                  spellCheck={false}
                />
              </label>
            </div>
            <div hidden={!bulk}>
              <label>
                Names and emails
                <textarea
                  name="roster"
                  disabled={!bulk}
                  required={bulk}
                  rows={5}
                  spellCheck={false}
                  aria-describedby="roster-help"
                  maxLength={24000}
                />
              </label>
              <p id="roster-help" className="muted">
                Paste up to 60 rows, one player per line. Separate each name and
                email with a comma or tab.
              </p>
            </div>
            <p className="muted">
              Double-check the addresses before saving. Only names stay visible.
              Share the signup link yourself. The app won’t send invitations.
            </p>
            <div className="access-row-actions">
              <button className="button button-primary" type="submit">
                {busy
                  ? "Saving…"
                  : bulk
                    ? "Save invitations"
                    : "Save invitation"}
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => {
                  setOpen(false);
                  setBulk(false);
                  setError("");
                }}
              >
                Cancel
              </button>
            </div>
          </fieldset>
        </form>
      )}
      {message && (
        <p role="status" className="invite-notice">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="identity-error invite-notice">
          {error}
        </p>
      )}
      {invites.isError ? (
        <p role="alert" className="invite-notice">
          Invitations couldn’t load. Use Refresh to try again.
        </p>
      ) : invites.isPending ? (
        <p role="status" className="invite-notice">
          Checking invitations…
        </p>
      ) : (
        waiting.length > 0 && (
          <ul aria-label="Waiting for signup">
            {waiting.map((item) => (
              <li className="access-row" key={item.inviteId}>
                <div>
                  <strong>{item.displayName}</strong>
                  <p className="muted">Awaiting request</p>
                </div>
                {!open &&
                  (withdraw?.inviteId === item.inviteId ? (
                    <div className="access-row-actions">
                      <button
                        className="button button-secondary"
                        type="button"
                        disabled={busy}
                        onClick={() => setWithdraw(null)}
                      >
                        Keep
                      </button>
                      <button
                        className="button button-primary"
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void save(
                            () => repository.withdrawInvitation(withdraw),
                            "Invitation withdrawn.",
                          )
                        }
                      >
                        Confirm withdrawal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="text-link"
                      disabled={busy}
                      aria-label={"Withdraw invitation for " + item.displayName}
                      onClick={() => {
                        setWithdraw(item);
                        setMessage("");
                        setError("");
                      }}
                    >
                      Withdraw
                    </button>
                  ))}
              </li>
            ))}
          </ul>
        )
      )}
      {invites.hasNextPage && (
        <button
          type="button"
          className="text-link access-more"
          disabled={invites.isFetchingNextPage}
          onClick={() => void invites.fetchNextPage()}
        >
          Load more invitations
        </button>
      )}
    </section>
  );
}
