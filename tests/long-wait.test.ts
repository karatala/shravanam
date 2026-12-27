import { expect, test } from "bun:test";
import { waitNote } from "../src/long-wait";

test("a long wait and a missing network get short notes in both languages", () => {
  expect(waitNote(false, true, true)).toBe("");
  expect(waitNote(true, true, true)).toBe("Дольше обычного");
  expect(waitNote(true, true, false)).toBe("Taking longer than usual");
  expect(waitNote(false, false, true)).toBe("Нет сети");
  expect(waitNote(true, false, false)).toBe("No network");
});
