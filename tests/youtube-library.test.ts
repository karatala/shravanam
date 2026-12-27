import { expect, test } from "bun:test";
import { importYouTubeRecords, youtubeLibraryUrl, youtubeCommentPreview, savedCommentEditorText, youtubeCommentRecord, commentExtractorArguments, shouldAutoLoadYouTubeMaterials, youtubeCover } from "../src/youtube-library";
import { groupedHistory, matchingFilePositions, removeBookmarksById, searchHistory, validLibraryCommand } from "../src/library";
import { validLibraryRequest } from "../src/library-client";
import { createListeningHistory } from "../src/listening-history";
import { validateLibrary, validImageDataUrl, MAX_IMAGE_BYTES } from "../src/data/model";
import { fetchYouTubeCover } from "../desktop/youtube.js";
import { encodeArchive, decodeArchive } from "../src/data/archive";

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
  expect(imported.map(record => record.kind)).toEqual(["chapter", "chapter", "text", "youtube-materials"]);
  expect(imported[0].value).toMatchObject({ mediaId: "recording", start: 0, end: 10 });
  expect(imported[1].value).toMatchObject({ start: 10, end: 30 });
  expect(imported[2].value).toMatchObject({ original: subtitles, edited: null, cues: [{ start: 1, end: 3, text: "Проверка" }] });
  const local = validateLibrary({ schemaVersion: 1, records: [...library.records, ...imported] });
  const track = local.records.find(record => record.kind === "text")!;
  track.value.edited = "Edited copy";
  expect(importYouTubeRecords(local, "recording", { ...metadata, subtitles: subtitles.replace("Проверка", "Правка") }, "ru")).toEqual([]);
  expect(() => importYouTubeRecords(local, "recording", { ...metadata, videoId: "12345678901" }, "ru")).toThrow();
  expect(importYouTubeRecords(local, "recording", { videoId, chapters: [], subtitles: null }, "en")).toMatchObject([{ kind: "youtube-materials", value: { mediaId: "recording", language: "en" } }]);
  expect(validLibraryCommand({ type: "import-youtube", mediaId: "recording", language: "en-US" })).toBe(true);
  for (const language of ["all", "../en", "en.*", "en,ru", "--all-subs"]) {
    expect(validLibraryCommand({ type: "import-youtube", mediaId: "recording", language })).toBe(false);
  }
});

test("description imports once and retains edited text while comments stay outside an ordinary metadata import", () => {
  const payload = { videoId, chapters: [], subtitles: null, description: "Original description", comments: [{ id: "c1", text: "Not selected" }] };
  const [description, status] = importYouTubeRecords(library, "recording", payload, "ru");
  expect(description).toMatchObject({ kind: "text", value: { role: "description", targetId: "recording", original: "Original description", edited: null } });
  const saved = validateLibrary({ schemaVersion: 1, records: [...library.records, { ...description, value: { ...description.value, edited: "My correction" } }, status] });
  expect(importYouTubeRecords(saved, "recording", { ...payload, description: "Changed upstream" }, "ru")).toEqual([]);
  expect(saved.records.some(record => record.kind === "text" && record.value.role === "comment")).toBe(false);
});

test("comment preview is bounded and deduplicated, and selected comments have stable source-linked record IDs", () => {
  const comment = { id: "UgxA.123", author: "Author", text: "Useful text", ignored: "https://signed.example.invalid/token" };
  const preview = youtubeCommentPreview({ videoId, chapters: [], subtitles: null, comments: [comment, comment, { ...comment, id: "other-id" }, ...Array.from({ length: 70 }, (entry, idx) => ({ id: `id-${idx}`, text: `Comment ${idx}` }))] }, 50);
  expect(preview.comments).toHaveLength(50);
  expect(preview.comments[0]).toEqual({ id: comment.id, author: "Author", text: "Useful text", url: `${url}&lc=UgxA.123` });
  expect(JSON.stringify(preview)).not.toContain("signed.example");
  const record = youtubeCommentRecord("recording", preview.comments[0], library)!;
  expect(record).toMatchObject({ kind: "text", value: { role: "comment", targetId: "recording", original: `Author\nUseful text\n\n${url}&lc=UgxA.123` } });
  const saved = validateLibrary({ schemaVersion: 1, records: [...library.records, record] });
  expect(youtubeCommentRecord("recording", preview.comments[0], saved)).toBeNull();
  expect(commentExtractorArguments(50, "visionos")).toBe("youtube:player_client=visionos;comment_sort=top;max_comments=50,50,0,0,1");
  expect(validLibraryRequest({ type: "youtube-comments", mediaId: "recording", limit: 200 })).toBe(true);
  expect(validLibraryRequest({ type: "youtube-comments", mediaId: "recording", limit: 100000 })).toBe(false);
  expect(() => commentExtractorArguments(100000)).toThrow();
});

test("quoted subtitle notes retain the text reference and exact source span", () => {
  const [track] = importYouTubeRecords(library, "recording", { videoId, chapters: [], subtitles }, "ru");
  const value = { targetId: "recording", text: "My comment", time: 1, fragment: { textId: track.id, start: 1, end: 3, quote: "Проверка" } };
  expect(validLibraryCommand({ type: "save", kind: "note", value })).toBe(true);
  const note = { id: "quoted-note", kind: "note", updatedAt: 1, value };
  expect(validateLibrary({ schemaVersion: 1, records: [...library.records, track, note] }).records).toContainEqual(note);
  expect(() => validateLibrary({ schemaVersion: 1, records: [...library.records, note] })).toThrow();
  expect(validLibraryCommand({ type: "save", kind: "note", value: { ...value, fragment: { ...value.fragment, end: 0 } } })).toBe(false);
});

test("history groups identical spans and bookmark removal includes selected named variants only", () => {
  const span = { mediaId: "recording", startedAt: 1000, endedAt: 61000, from: 0, to: 60 };
  const records = [...library.records, { id: "history-a", kind: "history", updatedAt: 1, value: span }, { id: "history-copy", kind: "history", updatedAt: 1, value: span },
    { id: "unnamed", kind: "bookmark", updatedAt: 1, value: { mediaId: "recording", time: 1, label: "" } },
    { id: "protected", kind: "bookmark", updatedAt: 1, value: { mediaId: "recording", time: 2, label: "" } },
    { id: "protected", kind: "bookmark", updatedAt: 2, value: { mediaId: "recording", time: 2, label: "Important" } }];
  const saved = validateLibrary({ schemaVersion: 1, records });
  const [group] = groupedHistory(saved, "кассета");
  expect(group.sessions).toHaveLength(1); expect(group.listenedSeconds).toBe(60);
  expect(validLibraryCommand({ type: "remove-bookmarks", ids: ["unnamed", "protected"] })).toBe(true);
  const next = removeBookmarksById(saved, ["unnamed", "protected", "recording"]);
  expect(next.records.some(record => record.id === "unnamed")).toBe(false);
  expect(next.records.some(record => record.id === "protected")).toBe(false);
  expect(next.records.some(record => record.id === "recording")).toBe(true);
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

const cover = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/B9sAAAAASUVORK5CYII=";
test("automatic material attempts survive export, remember unavailable languages and keep one offline cover", async () => {
  expect(shouldAutoLoadYouTubeMaterials(library, "recording", "ru")).toBe(true);
  expect(shouldAutoLoadYouTubeMaterials(library, "source", "ru")).toBe(false);
  const imported = importYouTubeRecords(library, "recording", { videoId, chapters: [], subtitles: null, thumbnail: cover }, "ru");
  const saved = validateLibrary({ schemaVersion: 1, records: [...library.records, ...imported] });
  expect(shouldAutoLoadYouTubeMaterials(saved, "recording", "RU")).toBe(false);
  expect(shouldAutoLoadYouTubeMaterials(saved, "recording", "en")).toBe(true);
  expect(youtubeCover(saved, "recording")).toBe(cover);
  expect(importYouTubeRecords(saved, "recording", { videoId, chapters: [], subtitles: null, thumbnail: cover }, "ru")).toEqual([]);
  const archive = await decodeArchive(await encodeArchive(saved));
  expect(youtubeCover(archive.payload, "recording")).toBe(cover);
  expect(shouldAutoLoadYouTubeMaterials(archive.payload, "recording", "ru")).toBe(false);
  expect(saved.records.some(record => record.kind === "text" && record.value.role === "comment")).toBe(false);
});

test("offline covers reject scripts, invalid bytes, oversize data and missing references", () => {
  expect(validImageDataUrl(cover)).toBe(true);
  for (const dataUrl of ["https://example.com/cover.png", "data:image/svg+xml;base64,PHN2Zy8+", "data:image/png;base64,SGVsbG8=", cover + "=", "data:image/png;base64," + "A".repeat(MAX_IMAGE_BYTES * 2)]) {
    expect(validImageDataUrl(dataUrl)).toBe(false);
    expect(() => importYouTubeRecords(library, "recording", { videoId, chapters: [], subtitles: null, thumbnail: dataUrl }, "ru")).toThrow();
  }
  expect(() => validateLibrary({ schemaVersion: 1, records: [...library.records, { id: "cover", kind: "image", updatedAt: 1, value: { targetId: "missing", role: "cover", dataUrl: cover } }] })).toThrow();
});

test("cover retrieval reads only a bounded public image and treats failures as optional", async () => {
  const bytes = Buffer.from(cover.split(",")[1], "base64");
  let requested = "";
  expect(await fetchYouTubeCover(videoId, undefined, async input => { requested = String(input); return new Response(bytes, { headers: { "content-type": "image/png" } }); })).toBe(cover);
  // The library gets the normal 320 px cover by default; the large sizes are only for the cover cache (src/cover-cache.ts).
  expect(requested).toBe(`https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`);
  const asked: string[] = [];
  expect(await fetchYouTubeCover(videoId, undefined, async input => { asked.push(String(input)); return String(input).includes("maxres") ? new Response(new Uint8Array(1000), { status: 404, headers: { "content-type": "image/jpeg" } }) : new Response(bytes, { headers: { "content-type": "image/png" } }); }, "720")).toBe(cover);
  expect(asked.map(address => address.split("/").at(-1))).toEqual(["maxresdefault.jpg", "sddefault.jpg"]);
  asked.length = 0;
  expect(await fetchYouTubeCover(videoId, undefined, async input => { asked.push(String(input)); return new Response(bytes, { headers: { "content-type": "image/png" } }); }, "normal")).toBe(cover);
  expect(asked).toEqual([`https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`]);
  expect(await fetchYouTubeCover(videoId, undefined, async () => new Response("html", { headers: { "content-type": "text/html" } }))).toBeNull();
  expect(await fetchYouTubeCover(videoId, undefined, async () => new Response(new Uint8Array(MAX_IMAGE_BYTES + 1), { headers: { "content-type": "image/png" } }))).toBeNull();
  expect(await fetchYouTubeCover(videoId, undefined, async () => { throw new Error("offline"); })).toBeNull();
  expect(await fetchYouTubeCover("../escape", undefined, async () => { throw new Error("must not fetch"); })).toBeNull();
});

test("an English fallback keeps its true track language and still completes the requested-language attempt", () => {
  const imported = importYouTubeRecords(library, "recording", { videoId, chapters: [], subtitles, subtitleLanguage: "en" }, "ru");
  const track = imported.find(record => record.kind === "text");
  expect(track).toMatchObject({ kind: "text", value: { role: "subtitle", language: "en", original: subtitles } });
  const saved = validateLibrary({ schemaVersion: 1, records: [...library.records, ...imported] });
  expect(shouldAutoLoadYouTubeMaterials(saved, "recording", "ru")).toBe(false);
  expect(importYouTubeRecords(saved, "recording", { videoId, chapters: [], subtitles, subtitleLanguage: "en" }, "en").filter(record => record.kind === "text")).toEqual([]);
});

test("a chunked oversized cover is cancelled before it can become portable data", async () => {
  let cancelled = false;
  let chunks = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) { chunks++; controller.enqueue(new Uint8Array(65536)); },
    cancel() { cancelled = true; }
  });
  const thumbnail = await fetchYouTubeCover(videoId, undefined, async () => new Response(stream, { headers: { "content-type": "image/png" } }));
  expect(thumbnail).toBeNull();
  expect(cancelled).toBe(true);
  expect(chunks).toBeLessThanOrEqual(6);
});

test("saved YouTube author is shown above the body while keeping the stored prefix", () => {
  const original = "@мудрость\nFirst line\nSecond line";
  expect(savedCommentEditorText(original, "@мудрость\nEdited text")).toEqual({author:"@мудрость", prefix:"@мудрость\n", body:"Edited text"});
  expect(savedCommentEditorText(original, "Only body")).toEqual({prefix:"", body:"Only body"});
  expect(savedCommentEditorText("No author\nNot a nickname", "No author\nNot a nickname")).toEqual({prefix:"",body:"No author\nNot a nickname"});
});
