import { expect, test } from "bun:test";
import { recordingCover, recordingMediaId } from "../src/recording-cover";
import { collectionTotals, listeningProgress, recordingCards, recordingCardData, recordingListened, recordingTrackTitle, smallestArc } from "../src/recording-card";
import { canonical, validateLibrary, type Library } from "../src/data/model";
import { recordingStateId } from "../src/recording-trash";

const png = "data:image/png;base64,iVBORw0KGgo=";
function fixture(): Library {
  return validateLibrary({ schemaVersion: 1, records: [
    { id: "source", kind: "source", updatedAt: 1, value: { title: "Source", sourceType: "video", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" } },
    { id: "media", kind: "media", updatedAt: 1, value: { title: "Full edited recording title", sourceId: "source", mediaType: "video", file: null } },
    { id: "cover", kind: "image", updatedAt: 1, value: { targetId: "media", role: "cover", dataUrl: png } },
    { id: "note", kind: "note", updatedAt: 1, value: { targetId: "source", text: "Saved note", time: null } },
    { id: "description", kind: "text", updatedAt: 1, value: { targetId: "media", role: "description", language: "", original: "My saved description", edited: null, cues: [] } },
    { id: "yt-4141414141414141414141-description", kind: "text", updatedAt: 1, value: { targetId: "media", role: "description", language: "", original: "Automatic description", edited: null, cues: [] } },
    { id: "session", kind: "history", updatedAt: 1, value: { mediaId: "media", startedAt: 1000, endedAt: 121000, from: 0, to: 120 } },
  ] });
}

test("recording artwork follows exact logical identity and canonical URLs, without title guesses", () => {
  const library = fixture();
  expect(recordingCover(library, { mediaId: "media" })).toBe(png);
  expect(recordingCover(library, { url: "https://youtu.be/dQw4w9WgXcQ?t=10", title: "Old title" })).toBe(png);
  expect(recordingMediaId(library, { url: "https://m.youtube.com/watch?v=dQw4w9WgXcQ&start=20" })).toBe("media");
  expect(recordingCover(library, { title: "Full edited recording title" })).toBeUndefined();
  expect(recordingMediaId(library, { title: "Full edited recording title" })).toBeUndefined();
  expect(recordingCover(library, { url: "https://www.youtube.com/watch?v=jNQXAC9IVRw", title: "Full edited recording title" })).toBe("https://i.ytimg.com/vi/jNQXAC9IVRw/hqdefault.jpg");
  expect(recordingCover(null, { url: "https://youtu.be/jNQXAC9IVRw" })).toBe("https://i.ytimg.com/vi/jNQXAC9IVRw/hqdefault.jpg");
  expect(recordingCover(null, { url: "javascript:alert(1)" })).toBeUndefined();
});

test("a known recording cannot borrow another source's image when its own cover is absent", () => {
  const library = fixture(); library.records = library.records.filter(record => record.kind !== "image");
  expect(recordingCover(library, { mediaId: "media", url: "https://youtu.be/jNQXAC9IVRw" })).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
  library.records.push({ id: "local", kind: "media", updatedAt: 1, value: { title: "Local file", sourceId: null, mediaType: "audio", file: null } });
  expect(recordingCover(library, { mediaId: "local", url: "https://youtu.be/jNQXAC9IVRw" })).toBeUndefined();
});

test("source cover fallback and conflicting source variants retain the current recording identity", () => {
  const library = fixture(), sourceImage = "data:image/jpeg;base64,/9j/AA==";
  library.records.push({ id: "source-cover", kind: "image", updatedAt: 1, value: { targetId: "source", role: "cover", dataUrl: sourceImage } });
  expect(recordingCover(library, { mediaId: "media" })).toBe(png);
  library.records = library.records.filter(record => record.id !== "cover");
  expect(recordingCover(library, { url: "https://youtu.be/dQw4w9WgXcQ" })).toBe(sourceImage);
  library.records.push({ id: "source", kind: "source", updatedAt: 0, value: { title: "Older conflicting source", sourceType: "video", url: "https://www.youtube.com/watch?v=jNQXAC9IVRw" } });
  expect(recordingMediaId(library, { url: "https://youtu.be/jNQXAC9IVRw" })).toBeUndefined();
  expect(recordingCover(library, { url: "https://youtu.be/jNQXAC9IVRw" })).toBe("https://i.ytimg.com/vi/jNQXAC9IVRw/hqdefault.jpg");
});

test("all recording cards share the same full title, saved-resource counts and listening total, including Trash", () => {
  const library = fixture(), before = canonical(library);
  library.records.push({ id: "cleared-description", kind: "text", updatedAt: 2, value: { targetId: "media", role: "description", language: "", original: "Removed contents", edited: "", cues: [] } });
  library.records.push({ id: recordingStateId("media"), kind: "recording-state", updatedAt: 3, value: { mediaId: "media", trashed: true } });
  const cards = recordingCards(library), data = recordingCardData(cards, library, { url: "https://youtu.be/dQw4w9WgXcQ", title: "Old download title" });
  expect(data).toMatchObject({ mediaId: "media", title: "Full edited recording title", cover: png, video: true, listenedSeconds: 120 });
  expect(data.resources).toEqual([{ kind: "note", count: 1, recordId: "note" }, { kind: "description", count: 1, recordId: "description" }]);
  expect(recordingCardData(cards, library, { mediaId: "media" })).toBe(data);
  expect(canonical({ ...library, records: library.records.filter(record => record.kind !== "recording-state" && record.id !== "cleared-description") })).toBe(before);
});

test("track display uses an explicit album or derives it from playlist membership", () => {
  const library = fixture();
  const media = library.records.find(record => record.kind === "media")!;
  if (media.kind !== "media") throw new Error("Missing media fixture");
  media.value.title = "«Book of Stories» — Chapter 2";
  library.records.push(
    { id: "album", kind: "playlist", updatedAt: 1, value: { title: "Book of Stories", mediaIds: [media.id] } },
    { id: "chapter", kind: "playlist", updatedAt: 1, value: { title: "Chapter 2", mediaIds: [media.id] } },
  );
  const card = () => recordingCards(library).get(media.id)!;
  expect(card()).toMatchObject({ title: "«Book of Stories» — Chapter 2", album: "Book of Stories" });
  expect(recordingTrackTitle(card())).toBe("Chapter 2");
  library.records.push({ id: "book", kind: "playlist", updatedAt: 1, value: { title: "Book", mediaIds: [media.id] } });
  expect(card().album).toBeUndefined();
  expect(recordingTrackTitle(card(), "Book of Stories")).toBe("Chapter 2");
  media.value.album = "My reading";
  expect(card().album).toBe("My reading");
  expect(recordingTrackTitle(card(), "Book of Stories")).toBe(media.value.title);
  expect(card().title).toBe("«Book of Stories» — Chapter 2");
});

test("a recording counts as listened at its end or after most of it, and the mark by hand wins", () => {
  expect(recordingListened({ listenedSeconds: 0, completed: true }, 600)).toBe(true);
  expect(recordingListened({ listenedSeconds: 540 }, 600)).toBe(true);
  expect(recordingListened({ listenedSeconds: 500 }, 600)).toBe(false);
  expect(recordingListened({ listenedSeconds: 500 }, undefined)).toBe(false);
  expect(recordingListened({ listenedSeconds: 600, listenedMark: false }, 600)).toBe(false);
  expect(recordingListened({ listenedSeconds: 0, listenedMark: true }, undefined)).toBe(true);
  const cards = new Map([["one", { title: "One", listenedSeconds: 0, duration: 100, completed: true, resources: [] }], ["two", { title: "Two", listenedSeconds: 0, resources: [] }]]);
  expect(collectionTotals(cards, ["one", "two"])).toEqual({ duration: 100, listened: false });
  expect(collectionTotals(cards, ["one"])).toEqual({ duration: 100, listened: true });
  expect(collectionTotals(cards, [])).toEqual({ duration: 0, listened: false });
});

test("the listening ring shows no arc before listening, a visible arc from the first seconds, minutes left and a full ring when listened", () => {
  const base = { listenedSeconds: 0 };
  expect(listeningProgress(base, 1800)).toEqual({ state: "none", share: 0 });
  // Under one minute and under one percent still draws a small arc.
  expect(listeningProgress({ listenedSeconds: 20 }, 3600)).toEqual({ state: "started", share: smallestArc, remaining: 3580 });
  // The saved position wins over the listening total, and the live position of the current recording wins over both.
  expect(listeningProgress({ listenedSeconds: 600, position: 900 }, 1800)).toEqual({ state: "started", share: 0.5, remaining: 900 });
  expect(listeningProgress({ listenedSeconds: 600, position: 900 }, 1800, 1200).remaining).toBe(600);
  expect(listeningProgress({ listenedSeconds: 1700 }, 1800).state).toBe("listened");
  expect(listeningProgress({ listenedSeconds: 1700, listenedMark: false }, 1800)).toEqual({ state: "started", share: 1700 / 1800, remaining: 100 });
  expect(listeningProgress({ listenedSeconds: 0, completed: true }, undefined)).toEqual({ state: "listened", share: 1 });
  // Without a duration there are no minutes left, only the small arc.
  expect(listeningProgress({ listenedSeconds: 300 }, undefined)).toEqual({ state: "started", share: smallestArc });
});
