import "fake-indexeddb/auto";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { deleteApp, initializeApp } from "firebase/app";
import {
  connectFirestoreEmulator,
  initializeFirestore,
} from "firebase/firestore";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { scoreOnlyDetail } from "../../src/domain/golf/round";
import { DraftScore } from "../../src/features/practice/DraftScore";
import { createOfficialRoundRepository } from "../../src/infrastructure/firebase/officialRoundRepository";
import { createPracticeRepository } from "../../src/infrastructure/firebase/practiceRepository";
import {
  createDraftDatabase,
  createRoundDraftRepository,
} from "../../src/infrastructure/local/roundDrafts";
import {
  fixtureDate,
  fixtureSeason,
  fixtureSnapshot,
  practiceId,
} from "../fixtures/golf";

it("shows a device-saved status when an interrupted send is opened offline", async () => {
  const uid = "fixture-player";
  const teamId = "fixture-team";
  const roundId = practiceId(801);
  const db = createDraftDatabase("offline-send-status");
  const drafts = createRoundDraftRepository(db, { teamId, uid });
  const app = initializeApp({ projectId: "demo-redhawks-golf" }, "send-status");
  const remote = initializeFirestore(app, {});
  connectFirestoreEmulator(remote, "127.0.0.1", 28080);
  const rounds = createPracticeRepository(remote, teamId);
  const official = createOfficialRoundRepository(remote, teamId);
  const client = new QueryClient();
  const retry = vi.fn();

  function view(localOnly: boolean) {
    return (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/player/rounds/" + roundId]}>
          <Routes>
            <Route
              path="/player/rounds/:roundId"
              element={
                <DraftScore
                  uid={uid}
                  drafts={drafts}
                  rounds={rounds}
                  official={official}
                  activeSeasonId={fixtureSeason}
                  today={fixtureDate}
                  localOnly={localOnly}
                  retry={retry}
                />
              }
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
  }

  try {
    const draft = await drafts.create({
      roundId,
      seasonId: fixtureSeason,
      playedOn: fixtureDate,
      courseSnapshot: fixtureSnapshot("front9"),
      mode: "quick",
      draftDetail: scoreOnlyDetail(46),
      baseResultRevision: null,
      baseDetailRevision: null,
    });
    const pending = await drafts.freeze(roundId, draft.draftRevision, "send-1");
    expect(
      (await drafts.startSync(roundId, pending.draftRevision))?.syncState,
    ).toBe("syncing");

    const { rerender } = render(view(true));
    expect(
      await screen.findByText("Saved on this device. Waiting to sync."),
    ).toBeVisible();
    expect(screen.getByText("46", { exact: true })).toBeVisible();
    rerender(view(false));
    expect(screen.getByRole("status")).toHaveTextContent(
      "Sending round to the team…",
    );
    expect(retry).not.toHaveBeenCalled();
  } finally {
    client.clear();
    db.close();
    await deleteApp(app);
  }
});
