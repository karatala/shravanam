import { expect, test } from "bun:test";
import { validateLibrary, type LibraryRecord } from "../src/data/model";
import { groupedResults, searchLibrary } from "../src/search-results";
import { appPageIds } from "../src/app-pages";
import { readFileSync } from "node:fs";

const library = (records: LibraryRecord[]) => validateLibrary({ schemaVersion: 1, records: [
  { id: "media-a", kind: "media", updatedAt: 1, value: { title: "Elephant story", author: "Ivan Teller", mediaType: "audio", file: null, sourceId: null } },
  { id: "media-b", kind: "media", updatedAt: 1, value: { title: "Second recording", mediaType: "audio", file: null, sourceId: null } },
  ...records
] });
const saved = library([
  { id: "chapter", kind: "chapter", updatedAt: 2, value: { mediaId: "media-b", start: 90, end: 120, title: "The elephant comes" } },
  { id: "bookmark", kind: "bookmark", updatedAt: 2, value: { mediaId: "media-b", time: 20, label: "Quiet place" } },
  { id: "note", kind: "note", updatedAt: 2, value: { targetId: "media-a", text: "An elephant never forgets", time: null } },
  { id: "playlist", kind: "playlist", updatedAt: 2, value: { title: "Elephant tales", mediaIds: ["media-a"] } },
]);

test("library search finds titles, authors, playlists and materials grouped by kind, with times", () => {
  const results = searchLibrary(saved, "elephant");
  expect(groupedResults(results).map(([kind]) => kind)).toEqual(["recording", "playlist", "chapter", "note"]);
  expect(results.find(result => result.kind === "chapter")).toMatchObject({ mediaId: "media-b", time: 90, title: "Second recording" });
  expect(results.find(result => result.kind === "playlist")).toMatchObject({ playlistId: "playlist" });
  expect(searchLibrary(saved, "teller").map(result => result.kind)).toEqual(["author"]);
  expect(searchLibrary(saved, "  ")).toEqual([]);
});

test("a material that matches only by the title of its recording is not a result", () => {
  expect(searchLibrary(saved, "second").map(result => result.kind)).toEqual(["recording"]);
});

test("kind filter and the search of one recording", () => {
  expect(searchLibrary(saved, "elephant", ["chapter"]).map(result => result.kind)).toEqual(["chapter"]);
  expect(searchLibrary(saved, "elephant", undefined, "media-a").map(result => result.kind)).toEqual(["note"]);
  expect(searchLibrary(saved, "quiet", undefined, "media-b")).toMatchObject([{ kind: "bookmark", time: 20 }]);
});

test("Search is a page with its panel, and the recording details have a search button beside More", () => {
  expect(appPageIds).toContain("search");
  const player = readFileSync(new URL("../src/Player.svelte", import.meta.url), "utf8");
  expect(player).toContain('<SearchPanel library={savedLibrary} active={panel === "search"}');
  for (const page of [player, readFileSync(new URL("../src/RecordingHeading.svelte", import.meta.url), "utf8")]) expect(page.match(/<RecordingSearchButton /g)).toHaveLength(1);
});
