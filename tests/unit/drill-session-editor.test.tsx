import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { DrillResults } from "../../src/application/golf/drillResults";
import type { DrillResult } from "../../src/domain/golf/drillResult";
import { DrillSessionEditor } from "../../src/features/drills/DrillSessionEditor";

it("submits the reviewed version and revision after the query data changes", async () => {
  const source = {
    seasonId: "fall",
    drillId: "example-drill",
    versionId: "original-version",
    assignmentId: null,
  };
  const uid = "fictional-player";
  const result: DrillResult = {
    ...source,
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    schemaVersion: 1,
    createdAt: 0,
    updatedAt: 1,
    createdBy: uid,
    playerId: uid,
    recordState: "active",
    drillTitle: "Fictional putting drill",
    revision: 1,
    performedOn: "2026-11-05",
    notes: null,
    measurementType: "successCount",
    attempts: 10,
    successes: 5,
    strokes: null,
  };
  const saveResult = vi
    .fn<DrillResults["saveResult"]>()
    .mockResolvedValue({ ...result, revision: 2 });
  const props = {
    uid,
    results: {
      saveResult,
      getResult: vi.fn(),
      listPlayerResults: vi.fn(),
      readProgress: vi.fn(),
      hasSameDaySession: vi.fn(),
      removeResult: vi.fn(),
    },
    source,
    dueOn: null,
    measurementType: "successCount" as const,
    attempts: 10,
    from: "2026-11-01",
    through: "2026-11-28",
    previous: result,
    cancel: vi.fn(),
    saved: vi.fn().mockResolvedValue(undefined),
  };
  const { rerender } = render(<DrillSessionEditor {...props} />);
  expect(
    screen.getByRole("heading", { name: "Edit session" }),
  ).toHaveAccessibleDescription(/Voluntary practice/);
  fireEvent.change(screen.getByLabelText("Successes out of 10"), {
    target: { value: "7" },
  });
  rerender(
    <DrillSessionEditor
      {...props}
      previous={{ ...result, revision: 2, successes: 8 }}
    />,
  );
  expect(screen.getByLabelText("Successes out of 10")).toHaveValue(7);
  fireEvent.click(screen.getByRole("button", { name: "Save session" }));
  await waitFor(() =>
    expect(saveResult).toHaveBeenCalledWith(
      uid,
      result.id,
      source,
      { score: 7, performedOn: result.performedOn, notes: null },
      1,
    ),
  );
});
