import { expect, test } from "bun:test";
import { validateLibrary, type LibraryRecord } from "../src/data/model";
import { highlightedExcerpt, savedItemGroups, savedKinds, savedResourceCounts } from "../src/saved-items";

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

test("archive search shows matched excerpts and source times instead of the opening preview", () => {
  const saved = library([
    { id: "deep", kind: "text", updatedAt: 1, value: { targetId: "media-a", role: "description", language: "ru", original: "Unrelated opening. ".repeat(80) + "Hidden target found at the end", edited: null, cues: [] } },
    { id: "transcript", kind: "text", updatedAt: 1, value: { targetId: "source-a", role: "transcript", language: "en", original: "", edited: null, cues: Array.from({ length: 20 }, (_, idx) => ({ start: 120 + idx, end: 121 + idx, text: `Target at ${idx}` })) } },
    { id: "quote", kind: "note", updatedAt: 1, value: { targetId: "media-a", time: 121, text: "Personal annotation", fragment: { textId: "transcript", start: 121, end: 122, quote: "Important quotation" } } }
  ]);
  const matches = savedItemGroups(saved, savedKinds, "target")[0].items;
  expect(matches.find(item => item.id === "deep")!.matches![0].preview).toContain("Hidden target");
  expect(matches.find(item => item.id === "deep")!.matches![0].preview.length).toBeLessThanOrEqual(222);
  const timed = matches.find(item => item.id === "transcript")!;
  expect(timed.matches).toHaveLength(8);
  expect(timed.matches![0]).toEqual({ time: 120, preview: "Target at 0" });
  expect(savedItemGroups(saved, savedKinds, "quotation")[0].items[0].matches![0]).toMatchObject({ time: 121, preview: "Personal annotation Important quotation" });
});

test("imported recordings without materials remain discoverable by their full title", () => {
  const saved = library([]);
  expect(savedItemGroups(saved, savedKinds, "").map(group=>group.mediaId)).toEqual(["media-a","media-b"]);
  expect(savedItemGroups(saved, savedKinds, "second")).toMatchObject([{mediaId:"media-b",items:[]}]);
  expect(savedItemGroups(saved,["bookmark"],"")).toEqual([]);
});

test("resource counts omit automatic descriptions while retaining manual edits and searchable originals", () => {
  const saved = library([
    { id: "yt-4141414141414141414141-description", kind: "text", updatedAt: 1, value: { targetId: "media-a", role: "description", language: "", original: "Automatically retrieved target", edited: null, cues: [] } },
    { id: "manual-description", kind: "text", updatedAt: 2, value: { targetId: "media-a", role: "description", language: "", original: "Manually saved", edited: null, cues: [] } },
    { id: "yt-4242424242424242424242-description", kind: "text", updatedAt: 3, value: { targetId: "media-a", role: "description", language: "", original: "Original", edited: "My edited description", cues: [] } },
  ]);
  const group = savedItemGroups(saved, savedKinds, "").find(group => group.mediaId === "media-a")!;
  expect(group.items).toHaveLength(2);
  expect(savedResourceCounts(group.items).description).toBe(2);
  const matches = savedItemGroups(saved, savedKinds, "retrieved target")[0].items;
  expect(matches).toHaveLength(1);
  expect(matches[0].matches![0].preview).toBe("Automatically retrieved target");
  expect(savedResourceCounts(matches).description).toBe(0);
});

test("highlighted excerpts preserve literal text and match punctuation without HTML execution", () => {
  const content = "<img src=x> Target TARGET foo.* завершение";
  const parts = highlightedExcerpt(content, "target foo.* ЗАВЕРШЕНИЕ");
  expect(parts.map(part => part.text).join("")).toBe(content);
  expect(parts.filter(part => part.matched).map(part => part.text)).toEqual(["Target", "TARGET", "foo.*", "завершение"]);
  expect(parts[0]).toEqual({ text: "<img src=x> ", matched: false });
  expect(highlightedExcerpt(content, "   ")).toEqual([{ text: content, matched: false }]);
});

test("a title-only search does not show unrelated subtitle or note excerpts", () => {
  const saved = library([
    { id: "subtitles", kind: "text", updatedAt: 1, value: { targetId: "media-a", role: "subtitle", language: "en", original: "", edited: null, cues: [{ start: 5, end: 6, text: "Unrelated opening caption" }] } },
    { id: "note", kind: "note", updatedAt: 2, value: { targetId: "media-a", time: null, text: "Another body" } },
  ]);
  const group = savedItemGroups(saved, savedKinds, "first recording")[0];
  expect(group.title).toBe("First recording"); expect(group.items).toHaveLength(2);
  expect(group.items.every(item => !item.matches?.length)).toBe(true);
});

test("search prefers a manually saved description over an identical automatic copy", () => {
  const value = { targetId: "media-a", role: "description" as const, language: "", original: "Shared matching description", edited: null, cues: [] };
  const saved = library([
    { id: "yt-4141414141414141414141-description", kind: "text", updatedAt: 1, value },
    { id: "manual-description", kind: "text", updatedAt: 2, value: { ...value } },
  ]);
  const group = savedItemGroups(saved, savedKinds, "matching")[0];
  expect(group.items).toHaveLength(1); expect(group.items[0].id).toBe("manual-description");
  expect(savedResourceCounts(group.items).description).toBe(1);
});

test("subtitle search uses edited text and its edited source times instead of stale original cues", () => {
  const saved = library([{ id: "subtitles", kind: "text", updatedAt: 1, value: { targetId: "media-a", role: "subtitle", language: "en", original: "Original", edited: "1\n00:00:12,000 --> 00:00:14,000\nTarget revised caption", cues: [{ start: 5, end: 6, text: "Target old caption" }] } }]);
  const group = savedItemGroups(saved, savedKinds, "target")[0];
  expect(group.items[0].matches).toEqual([{ time: 12, preview: "Target revised caption" }]);
  expect(savedItemGroups(saved, savedKinds, "old caption")).toEqual([]);
});
