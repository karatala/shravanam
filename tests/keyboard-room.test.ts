import { expect, test } from "bun:test";
import { keyboardMargin, neededScroll } from "../src/keyboard-room";

test("the caret line goes above the keyboard when visualViewport gets smaller", () => {
  const full = { top: 0, height: 800 }, keyboard = { top: 0, height: 420 }, caret = { top: 500, bottom: 520 };
  // Without the keyboard the line is visible, so nothing scrolls.
  expect(neededScroll(caret, full, 60)).toBe(0);
  // With the keyboard the container scrolls the line up to 48 px above the keyboard edge.
  expect(neededScroll(caret, keyboard, 60)).toBe(520 - (420 - keyboardMargin));
  // A taller keyboard needs more scroll; a line under the top bar scrolls down.
  expect(neededScroll(caret, { top: 0, height: 300 }, 60)).toBeGreaterThan(neededScroll(caret, keyboard, 60));
  expect(neededScroll({ top: 30, bottom: 50 }, keyboard, 60)).toBe(30 - 68);
  // A browser that moves visualViewport (offsetTop) counts from its top.
  expect(neededScroll(caret, { top: 200, height: 420 }, 60)).toBe(0);
});
