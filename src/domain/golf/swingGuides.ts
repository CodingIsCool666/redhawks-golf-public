// Coordinates are fractions of the uncropped video, independent of the screen.
export type GuidePoint = { x: number; y: number };
export type Shaft = { club: GuidePoint; grip: GuidePoint };
export type SwingGuides = {
  shaft: Shaft | null;
  head: (GuidePoint & { radius: number }) | null;
  vertical: number | null;
};
export const emptyGuides: SwingGuides = {
  shaft: null,
  head: null,
  vertical: null,
};

export type GuideTool = "shaft" | "vertical" | "head";
export function distance(a: GuidePoint, b: GuidePoint, aspect: number) {
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y);
}

export function placeGuide(
  guides: SwingGuides,
  tool: GuideTool,
  end: GuidePoint,
  aspect: number,
  start: GuidePoint | null,
): SwingGuides {
  if (tool === "vertical") return { ...guides, vertical: end.x };
  if (tool === "head") {
    // Radius is a fraction of image height so the circle stays round.
    const radius = start
      ? Math.max(0.02, Math.min(0.15, distance(start, end, aspect)))
      : (guides.head?.radius ?? 0.045);
    return { ...guides, head: { ...(start ?? end), radius } };
  }
  if (start) {
    if (distance(start, end, aspect) < 0.025) return guides;
    return { ...guides, shaft: { club: start, grip: end } };
  }
  if (!guides.shaft) return guides;
  const { club, grip } = guides.shaft;
  const moveClub = distance(club, end, aspect) < distance(grip, end, aspect);
  if (distance(moveClub ? grip : club, end, aspect) < 0.025) return guides;
  return {
    ...guides,
    shaft: moveClub ? { club: end, grip } : { club, grip: end },
  };
}
