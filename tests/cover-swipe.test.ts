import { expect, test } from "bun:test";
import { coverSwipeCanStart, coverSwipeCollapses, coverSwipeDirection, coverSwipeOffset, coverSwipeThreshold } from "../src/cover-swipe";

const start = { x: 200, y: 100, time: 0 };

test("the swipe starts only at the top of the page and away from the side edges", () => {
  expect(coverSwipeCanStart({ x: 200 }, 411, 0)).toBe(true);
  expect(coverSwipeCanStart({ x: 200 }, 411, 40)).toBe(false);
  expect(coverSwipeCanStart({ x: 10 }, 411, 0)).toBe(false);
  expect(coverSwipeCanStart({ x: 400 }, 411, 0)).toBe(false);
});

test("a short move waits, a move mostly down drags, up and sideways moves stay with the page", () => {
  expect(coverSwipeDirection(start, { x: 203, y: 105 })).toBe("waiting");
  expect(coverSwipeDirection(start, { x: 205, y: 130 })).toBe("dragging");
  expect(coverSwipeDirection(start, { x: 240, y: 120 })).toBe("ignored");
  expect(coverSwipeDirection(start, { x: 200, y: 70 })).toBe("ignored");
});

test("the cover follows the finger down, never up, and slower past the threshold", () => {
  expect(coverSwipeOffset(start, { y: 60 }, 231)).toBe(0);
  expect(coverSwipeOffset(start, { y: 150 }, 231)).toBe(50);
  const limit = coverSwipeThreshold(231);
  expect(coverSwipeOffset(start, { y: 100 + limit + 50 }, 231)).toBe(limit + 20);
});

test("a release past the threshold or a fast flick collapses, a slow short move returns the cover", () => {
  const height = 231, limit = coverSwipeThreshold(height);
  expect(limit).toBe(80.85);
  expect(coverSwipeCollapses(start, { x: 200, y: 100 + limit, time: 600 }, height)).toBe(true);
  expect(coverSwipeCollapses(start, { x: 200, y: 160, time: 600 }, height)).toBe(false);
  expect(coverSwipeCollapses(start, { x: 200, y: 140, time: 50 }, height)).toBe(true);
  expect(coverSwipeCollapses(start, { x: 200, y: 112, time: 10 }, height)).toBe(false);
  expect(coverSwipeThreshold(600)).toBe(96);
  expect(coverSwipeThreshold(80)).toBe(48);
});
