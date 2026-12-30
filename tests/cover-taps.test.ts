import { expect, test } from "bun:test";
import { coverDoubleTap, coverHoldSpeed, coverTapSide } from "../src/cover-taps";

test("only the sides of the cover jump", () => {
  expect(coverTapSide(20, 400)).toBe("back");
  expect(coverTapSide(200, 400)).toBeNull();
  expect(coverTapSide(380, 400)).toBe("forward");
});

test("two quick taps at one side jump; slow taps, taps at two sides and taps in the middle do not", () => {
  const first = { side: "forward" as const, time: 1000 };
  expect(coverDoubleTap(null, first)).toBeNull();
  expect(coverDoubleTap(first, { side: "forward", time: 1250 })).toBe("forward");
  expect(coverDoubleTap(first, { side: "forward", time: 1400 })).toBeNull();
  expect(coverDoubleTap(first, { side: "back", time: 1200 })).toBeNull();
  expect(coverDoubleTap({ side: null, time: 1000 }, { side: null, time: 1100 })).toBeNull();
});

test("a hold is always faster than the usual speed", () => {
  expect(coverHoldSpeed(1)).toBe(2);
  expect(coverHoldSpeed(1.75)).toBe(2);
  expect(coverHoldSpeed(2)).toBe(3);
});
