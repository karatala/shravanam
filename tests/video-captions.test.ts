import { expect, test } from "bun:test";
import { indexVideoCaptions, selectVideoCaptionTrack, videoCaptionAt, videoCaptionTracks, videoCaptionLanguages } from "../src/video-captions";
import type { Library, LibraryRecord } from "../src/data/model";
const subtitle = (word: string) => `WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n${word}\n`;
const text = (id: string, language: string, edited: string | null = null): LibraryRecord => ({ id, kind: "text", updatedAt: 0, value: { targetId: "movie", role: "subtitle", language, original: subtitle("Old"), edited, cues: [{ start: 1, end: 3, text: "Old" }] } });
const library: Library = { schemaVersion: 1, records: [{ id: "movie", kind: "media", updatedAt: 0, value: { title: "Movie", mediaType: "video", file: null, sourceId: null } }, text("english", "en"), text("russian", "ru", subtitle("Правка"))] };
test("saved edited cues and chosen language are authoritative; Off stays off", () => {
  const tracks = videoCaptionTracks(library, "movie"); expect(tracks[1].cues[0].text).toBe("Правка");
  expect(selectVideoCaptionTrack(tracks, null, ["ru-RU", "en"])?.id).toBe("russian"); expect(selectVideoCaptionTrack(tracks, "english", ["ru"])?.id).toBe("english"); expect(selectVideoCaptionTrack(tracks, "off", ["ru"])).toBeNull();
});
test("native subtitle preference bridge uses the existing bounded language validator", () => { expect(videoCaptionLanguages(["ru", "en-US", "RU"])).toEqual(["ru", "en-us"]); for (const value of [["all"], ["../ru"], ["ru", "en", "de", "fr", "uk", "pl", "sa"], null]) expect(() => videoCaptionLanguages(value)).toThrow(); });
test("invalid or empty edits never silently restore old captions; unrelated tracks excluded", () => {
  expect(videoCaptionTracks({ ...library, records: [...library.records, text("bad", "ru", "not timed text"), { ...text("other", "en"), value: { ...(text("other", "en") as any).value, targetId: "other-media" } }] }, "movie").map(track => track.id)).toEqual(["english", "russian"]);
  expect(videoCaptionTracks(library, "missing")).toEqual([]);
});
test("actual source-clock lookup handles gaps, overlaps, pause and seeks both ways", () => {
  const index = indexVideoCaptions([{ start: 1, end: 9, text: "Long" }, { start: 2, end: 3, text: "Short" }, { start: 5, end: 6, text: "Next" }]);
  expect(videoCaptionAt(index, 2.5)).toBe("Long\nShort"); expect(videoCaptionAt(index, 3)).toBe("Long"); expect(videoCaptionAt(index, 9)).toBe(""); expect(videoCaptionAt(index, 5.5)).toBe("Long\nNext"); expect(videoCaptionAt(index, 1)).toBe("Long"); expect(videoCaptionAt(index, 1)).toBe("Long"); expect(videoCaptionAt(index, -1)).toBe("");
});
test("transcripts and source-targeted tracks are available without duplicate audio players", () => {
  const sourceLibrary: Library = { ...library, records: [{ ...(library.records[0] as any), value: { ...(library.records[0] as any).value, sourceId: "source" } }, { ...(text("transcript", "en") as any), value: { ...(text("transcript", "en") as any).value, targetId: "source", role: "transcript" } }] };
  expect(videoCaptionTracks(sourceLibrary, "movie")[0]).toMatchObject({ id: "transcript", role: "transcript" });
});
