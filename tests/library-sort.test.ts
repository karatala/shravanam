import { expect, test } from "bun:test";
import { librarySortOptions, sortLibraryItems } from "../src/library-sort";

test("library title sorting is numeric, stable and leaves the playback sequence intact", () => {
  const rows = ["Глава 10", "глава 2", "Глава 2"];
  const title = (s: string) => s;
  expect(sortLibraryItems(rows, "title-asc", title, true)).toEqual(["глава 2", "Глава 2", "Глава 10"]);
  expect(sortLibraryItems(rows, "title-desc", title, true)).toEqual(["Глава 10", "глава 2", "Глава 2"]);
  expect(sortLibraryItems(rows, "default", title, true)).toBe(rows);
  expect(rows).toEqual(["Глава 10", "глава 2", "Глава 2"]);
});

test("tab-specific orders keep unknown sizes last and preserve equal values", () => {
  const rows = [{ title: "Unknown" }, { title: "Small", bytes: 42 }, { title: "Large", bytes: 400 }, { title: "Same size", bytes: 42 }];
  const sorted = (mode: "size-asc" | "size-desc") => sortLibraryItems(rows, mode, row => row.title, false, row => ({ bytes: row.bytes })).map(row => row.title);
  expect(sorted("size-asc")).toEqual(["Small", "Same size", "Large", "Unknown"]);
  expect(sorted("size-desc")).toEqual(["Large", "Small", "Same size", "Unknown"]);
  expect(librarySortOptions("downloads")).toContain("size-asc");
  expect(librarySortOptions("materials")).toContain("materials");
  expect(librarySortOptions("materials")).not.toContain("size-asc");
});
