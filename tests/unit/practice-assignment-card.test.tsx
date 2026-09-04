import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it } from "vitest";
import { PracticeAssignmentCard } from "../../src/features/drills/PlayerPracticePresentation";

function card(estimatedMinutes: number | null) {
  return (
    <MemoryRouter>
      <PracticeAssignmentCard
        assignment={{
          title: "Short putts",
          requiredSessions: 3,
          dueOn: null,
          targetStrokes: null,
          targetSuccesses: null,
          protocol: {
            category: "putting",
            attemptsRequired: 20,
            estimatedMinutes,
          },
        }}
        to="/player/practice/assignments/example"
      />
    </MemoryRouter>
  );
}

it("shows the estimate for one assigned session and omits unknown time", () => {
  const { rerender } = render(card(15));
  expect(screen.getByRole("link")).toHaveAccessibleName(
    /Short putts About 15 min per session Sessions 3/,
  );
  rerender(card(null));
  expect(screen.getByRole("link")).toHaveAccessibleName(
    "Short putts Sessions 3",
  );
});
