import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { RoundScore } from "../../src/features/practice/RoundScore";

it.each([
  { gross: 42, par: 36, visible: "+6", spoken: "+6 to par" },
  { gross: 71, par: 72, visible: "-1", spoken: "-1 to par" },
  { gross: 36, par: 36, visible: "E", spoken: "Even par" },
])(
  "shows $gross strokes against par $par",
  ({ gross, par, visible, spoken }) => {
    render(
      <a href="/player/rounds/example">
        <RoundScore gross={gross} par={par} />
      </a>,
    );
    expect(screen.getByText(visible)).toBeVisible();
    expect(screen.getByRole("link")).toHaveAccessibleName(
      `${gross} strokes ${spoken}`,
    );
  },
);

it("shows just the recorded total when the player doesn't know par", () => {
  render(
    <a href="/player/rounds/example">
      <RoundScore gross={45} par={null} />
    </a>,
  );
  expect(screen.getByRole("link")).toHaveAccessibleName("45 strokes");
  expect(screen.getByText("45")).toBeVisible();
  expect(screen.queryByText(/par|^E$/)).toBeNull();
});
