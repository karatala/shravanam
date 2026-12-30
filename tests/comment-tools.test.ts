import { expect, test } from "bun:test";
import { cachedComments, commentCacheLimitBytes, createCommentLoader, meteredConnection, pruneCommentCache, readCommentCache, storeComments } from "../src/comment-cache";
import { emojiCount, emojiHeavy } from "../src/comment-filter";
import { chapterListLines, chapterListText, chaptersDismissed, dismissChapters, findChapters, offeredChapters, orderedTimestamps, rememberOfferedChapters } from "../src/auto-chapters";
import { timestampChapters } from "../src/timestamp-import";
import { removeBookmarksById } from "../src/library";
import type { YouTubeComment } from "../src/youtube-library";
import type { Library } from "../src/data/model";

function memoryStorage() {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, values };
}
const comment = (id: string, text = "text"): YouTubeComment => ({ id, author: "Author", text, url: `https://www.youtube.com/watch?v=abcdefghijk&lc=${id}` });
const day = 24 * 3600_000;

test("joined emoji, flags and skin tones count once; more emoji than letters hides a comment", () => {
  expect(emojiCount("👨‍👩‍👧‍👦")).toBe(1);
  expect(emojiCount("🇷🇺🇺🇦")).toBe(2);
  expect(emojiCount("👍🏽")).toBe(1);
  expect(emojiHeavy("🔥🔥🔥 ok")).toBe(true);
  expect(emojiHeavy("Спасибо за лекцию 🙏")).toBe(false);
  expect(emojiHeavy("👨‍👩‍👧‍👦 ab")).toBe(false);
  expect(emojiHeavy("🇷🇺🇷🇺🇷🇺 1")).toBe(true);
  expect(emojiHeavy("12:30")).toBe(false);
  expect(emojiHeavy("")).toBe(false);
});

test("the comment cache shows entries at once, marks a day-old entry stale and forgets unused ones after 30 days", () => {
  const storage = memoryStorage(), now = 1_000 * day;
  storeComments("abcdefghijk", [comment("one")], now, storage);
  expect(cachedComments("abcdefghijk", now + 1000, storage)).toEqual({ comments: [comment("one")], stale: false });
  expect(cachedComments("abcdefghijk", now + day, storage)?.stale).toBe(true);
  expect(cachedComments("abcdefghijk", now + day + 31 * day, storage)).toBeNull();
  storage.setItem("shravanam-comment-cache", "{bad json");
  expect(readCommentCache(storage)).toEqual({});
});

test("the comment cache keeps its size limit and removes the least used entries first", () => {
  const big = "x".repeat(400 * 1024), now = 50 * day;
  const cache = Object.fromEntries(Array.from({ length: 8 }, (_, idx) => [`video${idx}`, { saved: now, used: now - idx * 1000, comments: [comment(String(idx), big)] }]));
  const pruned = pruneCommentCache(cache, now);
  expect(JSON.stringify(pruned).length).toBeLessThanOrEqual(commentCacheLimitBytes);
  expect(Object.keys(pruned)).toEqual(["video0", "video1", "video2", "video3", "video4"]);
});

test("automatic comment requests wait for each other, ask only the newest source and never ask a refused one again", async () => {
  let clock = 0;
  const waits: number[] = [], asked: string[] = [], applied: string[] = [];
  const loader = createCommentLoader({ gapMs: 15_000, now: () => clock, wait: async ms => { waits.push(ms); clock += ms; } });
  const request = (key: string, fail = false) => async () => { asked.push(key); if (fail) throw new Error("refused"); return [comment(key)]; };
  loader.load("first", request("first"), list => applied.push(list[0].id));
  await Bun.sleep(0);
  loader.load("second", request("second"), list => applied.push(list[0].id));
  loader.load("third", request("third", true), list => applied.push(list[0].id));
  for (let idx = 0; idx < 5; idx++) await Bun.sleep(0);
  expect(asked).toEqual(["first", "third"]);
  expect(waits).toEqual([15_000]);
  expect(applied).toEqual(["first"]);
  expect(loader.refused("third")).toBe(true);
  loader.load("third", request("third"), () => applied.push("again"));
  await Bun.sleep(0);
  expect(asked).toEqual(["first", "third"]);
});

test("a cellular or Save-Data connection counts as metered", () => {
  expect(meteredConnection({ type: "cellular" })).toBe(true);
  expect(meteredConnection({ saveData: true })).toBe(true);
  expect(meteredConnection({ type: "wifi" })).toBe(false);
  expect(meteredConnection(undefined)).toBe(false);
});

test("timestamps in usual forms: start, end of line, brackets, dashes and the forms of real comments", () => {
  const text = [
    "0:00 Вступление",
    "[1:02] Глава в скобках",
    "(2:03:04) Долгая метка",
    "Глава в конце строки - 2:10:00",
    "02:20:00 — Вопрос: ответ; уточнение",
    "02:30:00 — Тема: подтема",
    "02:40:00 — Тема: часть— ещё",
  ].join("\n");
  expect(orderedTimestamps(text)).toEqual([0, 62, 7384, 7800, 8400, 9000, 9600]);
  const chapters = timestampChapters([text], 10_000, []);
  expect(chapters.map(chapter => chapter.title)).toEqual(["Вступление", "Глава в скобках", "Долгая метка", "Глава в конце строки", "Вопрос: ответ; уточнение", "Тема: подтема", "Тема: часть— ещё"]);
  expect(timestampChapters(["Intro 0:00, then 1:30. End"], 600, []).map(chapter => chapter.start)).toEqual([0, 90]);
});

test("a chapter list needs 3 timestamps in increasing order inside the recording", () => {
  expect(chapterListText("0:00 a\n1:00 b\n2:00 c", 600)).toBe(true);
  expect(chapterListText("0:00 a\n1:00 b", 600)).toBe(false);
  expect(chapterListText("0:00 a\n2:00 b\n1:00 c", 600)).toBe(false);
  expect(chapterListText("0:00 a\n1:00 b\n20:00 c", 600)).toBe(false);
  expect(chapterListText("0:00 a\n1:00 b\n20:00 c", 0)).toBe(true);
});

const fromDescription = { kind: "description" as const };
const fromComment = (id: string) => ({ kind: "comment" as const, id });

test("the source with the most list lines wins and the other lists only add their own starts", () => {
  const sources = [{ origin: fromDescription, text: "0:00 Intro\n1:00 Part\n2:00 End" }, { origin: fromComment("many"), text: "0:02 a\n0:30 b\n1:03 c\n3:00 d" }, { origin: fromComment("joke"), text: "lol 5:00" }];
  const found = findChapters(sources, 600, [], []);
  expect(found.origin).toEqual(fromComment("many"));
  // 0:00 and 1:00 of the description are within 5 s of 0:02 and 1:03; 2:00 is new.
  expect(found.entries.map(entry => entry.start)).toEqual([2, 30, 63, 120, 180]);
  expect(found.entries.find(entry => entry.start === 120)?.title).toBe("End");
  expect(found.entries.map(entry => entry.end)).toEqual([30, 63, 120, 180, 600]);
});

test("the search only adds: no chapter near an existing one or near a start that it added before", () => {
  const sources = [{ origin: fromDescription, text: "0:00 Intro\n1:00 Part\n2:00 End\n3:00 Credits" }];
  const found = findChapters(sources, 600, [58], [180]);
  expect(found.entries.map(entry => entry.start)).toEqual([0, 120]);
  expect(found.entries[0]?.end).toBe(58);
  expect(findChapters(sources, 600, [0, 60, 120], [180]).entries).toEqual([]);
});

test("a time inside a sentence is no chapter, and a manual press accepts a short list", () => {
  expect(chapterListLines("See the answer at 33:25 in the talk.", 6000)).toEqual([]);
  expect(chapterListLines("1. 05:12 Intro\nOutro - 10:00", 6000).map(line => `${line.start} ${line.at}`)).toEqual(["312 start", "600 end"]);
  const short = [{ origin: fromDescription, text: "Topics:\n05:12 Second part\n12:00 Questions" }];
  expect(findChapters(short, 6000, [], []).entries).toEqual([]);
  expect(findChapters(short, 6000, [], [], true).entries.map(entry => entry.start)).toEqual([312, 720]);
  expect(findChapters([{ origin: fromComment("one"), text: "на 33:25" }], 6000, [], [], true).entries).toEqual([]);
  expect(findChapters([{ origin: fromComment("one"), text: "33:25 Главное" }], 6000, [], [], true).entries.map(entry => entry.start)).toEqual([2005]);
});

test("a stray line does not spoil a list, and starts after the end are left out", () => {
  const found = findChapters([{ origin: fromDescription, text: "0:00 a\n1:00 b\n0:30 stray\n2:00 c\n20:00 late" }], 600, [], []);
  expect(found.entries.map(entry => entry.start)).toEqual([0, 60, 120]);
});

test("the starts that the search added are remembered for each recording", () => {
  const storage = memoryStorage();
  rememberOfferedChapters("media-one", [0, 60], storage);
  rememberOfferedChapters("media-one", [60, 120], storage);
  rememberOfferedChapters("media-two", [5], storage);
  expect(offeredChapters("media-one", storage)).toEqual([0, 60, 120]);
  expect(offeredChapters("media-two", storage)).toEqual([5]);
  expect(offeredChapters("other", storage)).toEqual([]);
});

test("cancelled automatic chapters are not offered again on this device", () => {
  const storage = memoryStorage();
  expect(chaptersDismissed("media-one", storage)).toBe(false);
  dismissChapters("media-one", storage);
  dismissChapters("media-one", storage);
  expect(chaptersDismissed("media-one", storage)).toBe(true);
  expect(JSON.parse(storage.values.get("shravanam-auto-chapters-dismissed") ?? "[]")).toEqual(["media-one"]);
});

test("undo of automatic chapters removes chapter records by ID and keeps other kinds", () => {
  const library = { version: 1, records: [
    { id: "chapter-one", kind: "chapter", updatedAt: 1, value: { mediaId: "media", start: 0, end: 60, title: "One" } },
    { id: "note-one", kind: "note", updatedAt: 1, value: { targetId: "media", text: "Note", time: null } },
  ] } as unknown as Library;
  expect(removeBookmarksById(library, ["chapter-one", "note-one"]).records.map(record => record.id)).toEqual(["note-one"]);
});
