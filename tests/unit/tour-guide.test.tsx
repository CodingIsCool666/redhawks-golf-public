import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it } from "vitest";
import { TourGuide } from "../../src/features/drills/TourGuide";

function showGuide(coach = false) {
  render(
    <MemoryRouter>
      <TourGuide
        practicePath={coach ? "/coach/practice" : "/player/practice"}
        coach={coach}
      />
    </MemoryRouter>,
  );
}

it("uses nearest-foot make rates and derives the complement at the same distance", () => {
  showGuide();
  const table = within(
    screen.getByRole("table", { name: "Putting by distance" }),
  );
  for (const [feet, make, miss] of [
    [6, "77.7", "22.3"],
    [8, "52.2", "47.8"],
    [10, "39.5", "60.5"],
    [12, "31.4", "68.6"],
    [14, "25.2", "74.8"],
  ]) {
    const row = table.getByRole("row", {
      name: `${feet} ft ${make}% ${miss}%`,
    });
    expect(row).toBeVisible();
  }
  expect(screen.getByRole("link", { name: "Putting drills" })).toHaveAttribute(
    "href",
    "/player/practice/library?skill=putting",
  );
});

it("separates wedge lies and longer fairway shots, with no player links on a coach screen", () => {
  showGuide(true);
  fireEvent.click(screen.getByRole("button", { name: "Approach" }));
  const table = within(
    screen.getByRole("table", { name: "Average distance left to the hole" }),
  );
  expect(
    table.getByRole("row", { name: "30–39 yd 11.2 ft 17.8 ft" }),
  ).toBeVisible();
  expect(
    table.getByRole("row", { name: "90–100 yd 18.8 ft 33.9 ft" }),
  ).toBeVisible();
  expect(
    screen.queryByRole("table", { name: "Putting by distance" }),
  ).toBeNull();
  fireEvent.click(screen.getByText("Longer fairway approaches"));
  expect(screen.getByRole("row", { name: "162 yd 29 ft" })).toBeVisible();
  expect(screen.getByRole("link", { name: "Drill library" })).toHaveAttribute(
    "href",
    "/coach/practice",
  );
  expect(screen.queryByRole("link", { name: /drills/ })).toBeNull();
});
