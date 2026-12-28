/**
 * A swipe down on the Player cover collapses the Player into the mini player (owner request of 2026-12-28).
 * The cover follows the finger. A short or nearly horizontal move does nothing, and a release before the threshold returns the cover.
 * The gesture starts only when the page is at its top, so it never takes the page scrolling, and never at the side edges, which the system Back gesture owns.
 */
export const coverSwipe = {
  /** Free move in px before the gesture decides its direction. */
  slop: 10,
  /** Move down in px, or the part of the cover height, that collapses the Player on release. */
  distance: 96,
  share: 0.35,
  /** A fast flick down collapses even when it is short (px per ms). */
  flick: 0.6,
  /** Width in px at each side of the screen that the system Back gesture owns. */
  edge: 24,
} as const;

export type CoverSwipeStart = { x: number; y: number; time: number };
export type CoverSwipeState = "waiting" | "dragging" | "ignored";

/** The gesture can start at this point only when the page is at its top and the point is not at a side edge of the screen. */
export function coverSwipeCanStart(point: { x: number }, screenWidth: number, scrollTop: number): boolean {
  return scrollTop <= 0 && point.x > coverSwipe.edge && point.x < screenWidth - coverSwipe.edge;
}

/** After the free move: a move mostly down drags the cover, any other move (up, sideways, diagonal) leaves the touch to the page. */
export function coverSwipeDirection(start: CoverSwipeStart, point: { x: number; y: number }): CoverSwipeState {
  const down = point.y - start.y, side = Math.abs(point.x - start.x);
  if (Math.hypot(down, side) < coverSwipe.slop) return "waiting";
  return down > 0 && down > side * 1.5 ? "dragging" : "ignored";
}

/** The shift of the cover while it follows the finger: never up, and slower past the threshold, so the end of the move feels firm. */
export function coverSwipeOffset(start: CoverSwipeStart, point: { y: number }, coverHeight: number): number {
  const down = Math.max(0, point.y - start.y), limit = coverSwipeThreshold(coverHeight);
  return down <= limit ? down : limit + (down - limit) * 0.4;
}

export function coverSwipeThreshold(coverHeight: number): number {
  return Math.min(coverSwipe.distance, Math.max(48, coverHeight * coverSwipe.share));
}

/** On release: collapse when the move passed the threshold, or when it was a fast flick down of at least the free move. */
export function coverSwipeCollapses(start: CoverSwipeStart, end: CoverSwipeStart, coverHeight: number): boolean {
  const down = end.y - start.y, time = Math.max(1, end.time - start.time);
  return down >= coverSwipeThreshold(coverHeight) || down >= coverSwipe.slop * 2 && down / time >= coverSwipe.flick;
}
