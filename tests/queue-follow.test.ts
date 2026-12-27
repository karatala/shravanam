import { expect, test } from "bun:test";
import { queueFollow } from "../src/queue-follow";

test("repeated playback updates of the same current row never scroll the queue", () => {
  let followed = "";
  expect(queueFollow(followed, "q:3", true, false)).toBe("scroll");
  followed = "q:3";
  for (let idx = 0; idx < 50; idx++) expect(queueFollow(followed, "q:3", idx % 2 === 0, idx % 3 === 0)).toBe("none");
});

test("a new current recording is followed only when its earlier row was visible and nothing held the list", () => {
  expect(queueFollow("q:3", "q:4", true, false)).toBe("scroll");
  expect(queueFollow("q:3", "q:4", false, false)).toBe("stay");
  expect(queueFollow("q:3", "q:4", true, true)).toBe("stay");
  expect(queueFollow("q:3", "", true, false)).toBe("none");
});
