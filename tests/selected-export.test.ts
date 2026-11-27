import { expect, test } from "bun:test";
import { decodeArchive } from "../src/data/archive";
import { validateLibrary, type LibraryRecord } from "../src/data/model";
import { exportSelected, selectedLibrary, selectionFormats } from "../src/selected-export";
import { parseSubtitles } from "../src/timed-text";

const fixture = (records: LibraryRecord[]) => validateLibrary({ schemaVersion: 1, records: [
  { id: "source", kind: "source", updatedAt: 1, value: { title: "Source", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", sourceType: "video" } },
  { id: "media", kind: "media", updatedAt: 1, value: { title: "Full recording title", mediaType: "audio", file: null, sourceId: "source" } },
  ...records
] });
const track: LibraryRecord = { id: "track", kind: "text", updatedAt: 1, value: { targetId: "source", role: "transcript", language: "ru", original: "", edited: null, cues: [{ start: 3600.123, end: 3602.456, text: "First line\nSecond line" }] } };

test("selected archive includes required reference closure and excludes unrelated records", async () => {
  const saved = fixture([track,
    { id: "note", kind: "note", updatedAt: 2, value: { targetId: "media", time: 3600.123, text: "My selected note", fragment: { textId: "track", start: 3600.123, end: 3602.456, quote: "First line" } } },
    { id: "private-note", kind: "note", updatedAt: 2, value: { targetId: "media", time: null, text: "Not selected" } },
    { id: "progress", kind: "progress", updatedAt: 1, value: { mediaId: "media", position: 12, duration: 90, completed: false } }
  ]);
  const subset = selectedLibrary(saved, ["note"]);
  expect(subset.records.map(record => record.id).sort()).toEqual(["media", "note", "source", "track"]);
  const exported = await exportSelected(saved, ["note"], "json");
  expect((await decodeArchive(exported.text)).payload).toEqual(subset);
  expect(exported.text).not.toContain("Not selected");
  const markdown = await exportSelected(saved, ["note"], "md");
  expect(markdown.text).toContain("Full recording title");
  expect(markdown.text).toContain("t=3600");
  expect(markdown.text).toContain("> First line");
  expect(markdown.text).not.toContain("Second line");
  expect(selectionFormats(saved, ["note"])).toEqual(["json", "md"]);
  expect((await exportSelected(saved, ["track", "note"], "md")).text.match(/# Full recording title/g)).toHaveLength(1);
});

test("source material export retains recording context and timed text round trips", async () => {
  const saved = fixture([track]);
  expect(selectedLibrary(saved, ["track"]).records.map(record => record.id)).toEqual(["source", "media", "track"]);
  expect(selectionFormats(saved, ["track"])).toEqual(["json", "md", "srt", "vtt"]);
  for (const format of ["srt", "vtt"] as const) {
    const exported = await exportSelected(saved, ["track"], format);
    expect(parseSubtitles(exported.text)).toEqual(track.value.cues);
    expect(exported.filename).toEndWith(`.${format}`);
  }
});

test("exports use edited timed text, retain incomplete text and reject stale selections", async () => {
  const saved = fixture([{ ...track, value: { ...track.value, edited: "WEBVTT\n\n00:01.100 --> 00:02.200\nEdited" } }]);
  expect((await exportSelected(saved, ["track"], "srt")).text).toContain("00:00:01,100 --> 00:00:02,200\nEdited");
  const invalid = fixture([{ ...track, value: { ...track.value, edited: "Unfinished draft" } }]);
  expect(selectionFormats(invalid, ["track"])).toEqual(["json", "md"]);
  expect((await exportSelected(invalid, ["track"], "md")).text).toContain("Unfinished draft");
  await expect(exportSelected(saved, ["missing"], "json")).rejects.toThrow("selected material changed");
});
