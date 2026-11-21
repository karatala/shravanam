import { expect, test } from "bun:test";
import { importYouTubeRecords, youtubeLibraryUrl } from "../src/youtube-library";
import { matchingFilePositions, searchHistory, validLibraryCommand } from "../src/library";
import { createListeningHistory } from "../src/listening-history";
import { validateLibrary } from "../src/data/model";

const videoId = "jNQXAC9IVRw";
const url = `https://www.youtube.com/watch?v=${videoId}`;
const library = validateLibrary({ schemaVersion: 1, records: [
  { id: "source", kind: "source", updatedAt: 1, value: { url, sourceType: "video", title: "Видео" } },
  { id: "recording", kind: "media", updatedAt: 1, value: { title: "Старая кассета", mediaType: "video", file: null, sourceId: "source" } }
] });
const subtitles = "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nПроверка\n";
test("YouTube import targets canonical source, preserves original and never overwrites local edits or existing chapters", () => {
  const metadata = { videoId, duration: 30, chapters: [{ title: "One", start_time: 0 }, { title: "Two", start_time: 10 }], subtitles };
  expect(youtubeLibraryUrl(library, "recording")).toBe(url);
  const imported = importYouTubeRecords(library, "recording", metadata, "ru");
  expect(imported.map(record => record.kind)).toEqual(["chapter", "chapter", "text"]);
  expect(imported[0].value).toMatchObject({ mediaId: "recording", start: 0, end: 10 });
  expect(imported[1].value).toMatchObject({ start: 10, end: 30 });
  expect(imported[2].value).toMatchObject({ original: subtitles, edited: null, cues: [{ start: 1, end: 3, text: "Проверка" }] });
  const local = validateLibrary({ schemaVersion: 1, records: [...library.records, ...imported] });
  const track = local.records.find(record => record.kind === "text")!;
  track.value.edited = "Edited copy";
  expect(importYouTubeRecords(local, "recording", { ...metadata, subtitles: subtitles.replace("Проверка", "Правка") }, "ru")).toEqual([]);
  expect(() => importYouTubeRecords(local, "recording", { ...metadata, videoId: "12345678901" }, "ru")).toThrow();
  expect(() => importYouTubeRecords(local, "recording", { videoId, chapters: [], subtitles: null }, "en")).toThrow(/No chapters/);
  expect(validLibraryCommand({ type: "import-youtube", mediaId: "recording", language: "en-US" })).toBe(true);
  for (const language of ["all", "../en", "en.*", "en,ru", "--all-subs"]) {
    expect(validLibraryCommand({ type: "import-youtube", mediaId: "recording", language })).toBe(false);
  }
});

test("matching position suggestions require exactly the same file metadata and keep local IDs separate", () => {
  const file = { name: "Книга.mp3", size: 3000, lastModified: 1000 };
  const files = [file, file, { ...file, size: 12 }, { ...file, lastModified: 20 }, { ...file, name: "Другая.mp3" }];
  const records = validateLibrary({ schemaVersion: 1, records: files.flatMap((identity, index) => [
    { id: `m-${index}`, kind: "media", updatedAt: 1, value: { title: identity.name, mediaType: "audio", file: identity, sourceId: null } },
    { id: `p-${index}`, kind: "progress", updatedAt: 1, value: { mediaId: `m-${index}`, position: 12, duration: 30, completed: false } }
  ]) }).records;
  expect(matchingFilePositions(records, "m-0").map(record => record.id)).toEqual(["p-1"]);
  expect(matchingFilePositions(records, null)).toEqual([]);
});

test("history counts actual playback, splits at seek/pause, and finds recordings in any case", () => {
  const history = createListeningHistory("device");
  const sample = (position: number, playing: boolean, now: number) => history.sample({ mediaId: "recording", position, playing, now });
  expect(sample(20, false, 0)).toBeNull();
  expect(sample(20, true, 1000)).toBeNull();
  const first = sample(22, true, 3000)!;
  expect(first.value).toMatchObject({ from: 20, to: 22, startedAt: 1000 });
  expect(sample(23, false, 4000)?.id).toBe(first.id);
  expect(sample(23, false, 6000)).toBeNull();
  expect(sample(23, true, 7000)).toBeNull();
  expect(sample(1000, true, 8000)).toBeNull();
  const second = sample(1001, true, 9000)!;
  expect(second.id).not.toBe(first.id);
  const combined = validateLibrary({ schemaVersion: 1, records: [...library.records, ...[first, second].map(entry => ({ ...entry, kind: "history", updatedAt: entry.value.endedAt }))] });
  expect(searchHistory(combined, "КАСС старая").map(entry => entry.from)).toEqual([1000, 20]);
  expect(searchHistory(combined, "missing")).toEqual([]);
});
