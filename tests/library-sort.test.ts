import { expect, test } from "bun:test";
import { sortLibraryItems } from "../src/library-sort";

test("library title sorting is numeric, stable and leaves the playback sequence intact", () => {
  const rows = ["Глава 10", "глава 2", "Глава 2"];
  const title = (s: string) => s;
  expect(sortLibraryItems(rows, "title-asc", title, true)).toEqual(["глава 2", "Глава 2", "Глава 10"]);
  expect(sortLibraryItems(rows, "title-desc", title, true)).toEqual(["Глава 10", "глава 2", "Глава 2"]);
  expect(sortLibraryItems(rows, "default", title, true)).toBe(rows);
  expect(rows).toEqual(["Глава 10", "глава 2", "Глава 2"]);
});
