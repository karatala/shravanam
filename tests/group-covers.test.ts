import { expect, test } from "bun:test";
import { memberView } from "../src/group-covers";

test("the covers switch changes recordings in an open group for every list view", () => {
  for (const view of ["text", "compact", "covers"] as const) expect(memberView(view, true)).not.toBe(memberView(view, false));
  expect(memberView("text", true)).toBe("compact");
  expect(memberView("covers", true)).toBe("covers");
  expect(memberView("compact", false)).toBe("text");
});
