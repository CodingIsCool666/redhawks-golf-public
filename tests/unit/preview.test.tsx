import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { PreviewApp } from "../../src/app/PreviewApp";

function renderRoute(path: string) {
  return render(
    <MemoryRouter initialEntries={[path === "/" ? "/preview" : path]}>
      <Routes>
        <Route path="/preview/*" element={<PreviewApp />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("preview routes", () => {
  it("opens the player home and identifies the sample data", () => {
    renderRoute("/");
    expect(screen.getByRole("heading", { name: "My team" })).toBeVisible();
    expect(screen.getAllByText(/Sample data/)).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Open practice" })).toHaveAttribute(
      "href",
      "/preview/player/practice",
    );
    expect(
      screen.getByRole("link", { name: "View scorecard" }),
    ).toHaveAttribute("href", "/preview/player/rounds/cedar-bluff-9");
  });

  it("shows all nine holes and the actual fixture totals", () => {
    renderRoute("/preview/player/rounds/cedar-bluff-9");
    const scorecard = screen.getByRole("table", { name: "Strokes by hole" });
    expect(within(scorecard).getAllByRole("row")).toHaveLength(11);
    const total = within(scorecard).getByRole("row", {
      name: "Total 36 42 +6",
    });
    expect(total).toBeVisible();
  });

  it("labels missing holes on a score-only round", () => {
    renderRoute("/preview/player/rounds/pecan-ridge-18");
    expect(
      screen.getByText("This score-only round has no hole-by-hole results."),
    ).toBeVisible();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows separate practice totals in the coach workspace", () => {
    renderRoute("/preview/coach/overview");
    expect(
      screen.getByRole("heading", { name: "Team overview" }),
    ).toBeVisible();
    expect(screen.getByText("9-hole rounds")).toBeVisible();
    expect(screen.getByText("18-hole rounds")).toBeVisible();
    const activity = screen.getByRole("table", {
      name: "Practice activity by player",
    });
    expect(within(activity).getAllByRole("row")).toHaveLength(5);
  });

  it("recovers from a missing sample round", () => {
    renderRoute("/preview/player/rounds/unknown");
    expect(
      screen.getByRole("heading", { name: "Round unavailable" }),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Back to practice rounds" }),
    ).toBeVisible();
  });
});
