import { expect, test } from "bun:test";
import { readCardSwipes, recordingSwipeActions } from "../src/card-swipes";
const stored = (value: string) => ({ getItem: () => value });
test("missing and damaged swipe preferences preserve safe per-side defaults", () => {
  expect(readCardSwipes(null)).toEqual({ left: ["trash"], right: ["append", "next"] });
  expect(readCardSwipes(stored("!"))).toEqual(readCardSwipes(null));
  expect(readCardSwipes(stored('{"left":[],"right":["trash","trash"]}'))).toEqual({ left: [], right: ["append", "next"] });
});
test("revealing alternatives never promotes an unavailable primary to a full swipe", () => {
  const action = { label: "Remove", path: "", run() {} };
  expect(recordingSwipeActions(["append", "trash"], { trash: action })).toEqual([{ ...action, fullSwipe: false }]);
  expect(recordingSwipeActions(["trash", "next"], { trash: action, next: { ...action, label:"Next" } }).map(a => [a.label, a.fullSwipe])).toEqual([["Remove", true], ["Next", false]]);
  expect(recordingSwipeActions([], { trash: action })).toEqual([]);
});
