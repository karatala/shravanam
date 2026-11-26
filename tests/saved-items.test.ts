import { expect, test } from "bun:test";
import { validateLibrary, type LibraryRecord } from "../src/data/model";
import { savedItemGroups, savedKinds } from "../src/saved-items";

const library = (records: LibraryRecord[]) => validateLibrary({ schemaVersion: 1, records: [
  { id: "source-a", kind: "source", updatedAt: 1, value: { title: "Source", url: "https://example.org/recording", sourceType: "video" } },
  { id: "media-a", kind: "media", updatedAt: 1, value: { title: "First recording", mediaType: "audio", file: null, sourceId: "source-a" } },
  { id: "media-b", kind: "media", updatedAt: 1, value: { title: "Second recording", mediaType: "audio", file: null, sourceId: null } },
  ...records
] });

test("saved materials group source and media records without selecting another device's position", () => {
  const saved = library([
    { id: "note", kind: "note", updatedAt: 2, value: { targetId: "source-a", text: "Source note", time: null } },
    { id: "bookmark", kind: "bookmark", updatedAt: 3, value: { mediaId: "media-a", time: 20, label: "Useful place" } },
    { id: "bookmark-copy", kind: "bookmark", updatedAt: 4, value: { mediaId: "media-a", time: 20, label: "Useful place" } },
    { id: "other-bookmark", kind: "bookmark", updatedAt: 1, value: { mediaId: "media-b", time: 10, label: "Other place" } },
    { id: "old-progress", kind: "progress", updatedAt: 1, value: { mediaId: "media-a", position: 44, duration: 100, completed: false } },
    { id: "new-progress", kind: "progress", updatedAt: 2, value: { mediaId: "media-a", position: 55, duration: 100, completed: false } },
    { id: "history", kind: "history", updatedAt: 2, value: { mediaId: "media-a", startedAt: 1000, endedAt: 61000, from: 0, to: 60 } }
  ]);
  const groups = savedItemGroups(saved, savedKinds, "");
  expect(groups).toHaveLength(2);
  expect(groups[0]).toMatchObject({ mediaId: "media-a", title: "First recording", listenedSeconds: 60 });
  expect(groups[0]).not.toHaveProperty("position");
  expect(groups[0].items.map(item => item.kind)).toEqual(["bookmark", "note"]);
  expect(groups[0].items[0].time).toBe(20);
  expect(groups[1].items).toHaveLength(1);
});

test("saved previews stay bounded without merging texts that share the same beginning", () => {
  const beginning = "Common beginning ".repeat(40);
  const track = (id: string, ending: string, start = 0): LibraryRecord => ({ id, kind: "text", updatedAt: 1, value: { targetId: "media-a", role: "subtitle", language: "ru", original: "", edited: null, cues: [{ start, end: start + 1, text: beginning + ending }] } });
  const saved = library([track("first", "unique ending alpha"), track("duplicate", "unique ending alpha"), track("second", "unique ending beta"), track("other-timing", "unique ending alpha", 4)]);
  const items = savedItemGroups(saved, savedKinds, "")[0].items;
  expect(items).toHaveLength(3);
  expect(items.every(item => item.preview.length <= 240)).toBe(true);
  expect(items.every(item => item.preview.startsWith("Common beginning"))).toBe(true);
  expect(new Set(items.map(item => item.preview)).size).toBe(1);
  expect(savedItemGroups(saved, savedKinds, "unique ending beta")[0].items).toMatchObject([{ id: "second" }]);
});

test("saved filters and full-text search include edited content and language", () => {
  const saved = library([
    { id: "note", kind: "note", updatedAt: 1, value: { targetId: "source-a", text: "Source note", time: null } },
    { id: "description", kind: "text", updatedAt: 1, value: { targetId: "media-a", role: "description", language: "ru", original: "Old wording", edited: "Edited description", cues: [] } },
    { id: "bookmark", kind: "bookmark", updatedAt: 1, value: { mediaId: "media-b", time: 12, label: "Useful" } }
  ]);
  expect(savedItemGroups(saved, ["note"], "SOURCE")[0].items).toMatchObject([{ id: "note" }]);
  expect(savedItemGroups(saved, ["description"], "first ru edited")[0].items).toMatchObject([{ id: "description", preview: "Edited description" }]);
  expect(savedItemGroups(saved, ["description"], "old wording")).toEqual([]);
  expect(savedItemGroups(saved, ["bookmark"], "second")[0].mediaId).toBe("media-b");
  expect(savedItemGroups(saved, [], "")).toEqual([]);
});
