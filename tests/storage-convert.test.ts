import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { defaultAudioEffects } from "../src/audio-effects";
import { convertLibrary } from "../src/data/db/convert";
import { usableRecords } from "../src/data/db/earlier";
import { decodeSleeps } from "../src/data/db/listening";
import { openSchema, transaction, type Sql, type SqlValue } from "../src/data/db/schema";
import { validateLibrary, type Library, type LibraryRecord } from "../src/data/model";
import { recordingStateId } from "../src/data/recording-state-id";
import { parseSubtitles } from "../src/timed-text";

function memory(): Sql {
  const database = new Database(":memory:");
  const sql: Sql = { exec: text => { database.exec(text); }, run: (text, ...values) => { database.query(text).run(...values); }, all: <Row>(text: string, ...values: SqlValue[]) => database.query(text).all(...values) as Row[] };
  openSchema(sql);
  return sql;
}
const time = 1797558400000;
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const video = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";

function library(): Library {
  const records: LibraryRecord[] = [
    { id: "source-video", kind: "source", updatedAt: time, value: { title: "Лекция 12", url: video, sourceType: "video" } },
    { id: "m-video", kind: "media", updatedAt: time, value: { title: "Лекция 12", author: "Лектор", album: "Курс", duration: 5400, mediaType: "video", file: null, sourceId: "source-video" } },
    { id: "m-file", kind: "media", updatedAt: time, value: { title: "gita_2_13", mediaType: "audio", file: { name: "gita_2_13.mp3", size: 48213344, lastModified: 1 }, sourceId: null } },
    { id: "p-other", kind: "progress", updatedAt: time + 5000, value: { mediaId: "m-video", position: 99, duration: 5410, completed: false } },
    { id: "p-own", kind: "progress", updatedAt: time, value: { mediaId: "m-video", position: 1834.23, duration: 5410.4, completed: false } },
    { id: "p-file", kind: "progress", updatedAt: time, value: { mediaId: "m-file", position: 0, duration: 3022, completed: false } },
    { id: recordingStateId("m-file"), kind: "recording-state", updatedAt: time + 100000, value: { mediaId: "m-file", trashed: true, listened: true } },
    { id: "h-one", kind: "history", updatedAt: time, value: { mediaId: "m-video", startedAt: 1, endedAt: 2, from: 0, to: 45 } },
    { id: "h-two", kind: "history", updatedAt: time, value: { mediaId: "m-video", startedAt: 3, endedAt: 4, from: 15, to: 30 } },
    { id: "b-one", kind: "bookmark", updatedAt: time, value: { mediaId: "m-video", time: 1200.4, label: "про душу" } },
    { id: "b-two", kind: "bookmark", updatedAt: time, value: { mediaId: "m-video", time: 1200.9, label: "" } },
    { id: "b-three", kind: "bookmark", updatedAt: time, value: { mediaId: "m-video", time: 1200.7, label: "важно" } },
    { id: "yt-1-sub-ru", kind: "text", updatedAt: 0, value: { targetId: "m-video", role: "subtitle", language: "ru", original: "WEBVTT\n\n00:01.000 --> 00:02.500\nПервая <b>строка</b>\nвторая\n", edited: "1\n00:00:01,000 --> 00:00:02,500\nПравка\n", cues: [] } },
    { id: "d1-t", kind: "text", updatedAt: time, value: { targetId: "m-video", role: "transcript", language: "und", original: "WEBVTT\n\n00:01.000 --> 00:02.000\nРечь\n", edited: null, cues: [] } },
    { id: "n-one", kind: "note", updatedAt: time, value: { targetId: "m-video", text: "мысль", time: null, fragment: { textId: "yt-1-sub-ru", start: 1, end: 2.5, quote: "Первая" } } },
    { id: "n-two", kind: "note", updatedAt: time, value: { targetId: "m-video", text: "другая", time: 7 } },
    { id: "n-list", kind: "note", updatedAt: time, value: { targetId: "pl-managed", text: "о списке", time: null } },
    { id: "yt-1-description", kind: "text", updatedAt: 0, value: { targetId: "m-video", role: "description", language: "", original: "Описание", edited: "Моё описание", cues: [] } },
    { id: "yt-comment-1", kind: "text", updatedAt: 0, value: { targetId: "m-video", role: "comment", language: "", original: `@имя\nСпасибо за лекцию\n\n${video}&lc=UgxK3`, edited: null, cues: [] } },
    { id: "yt-1-cover", kind: "image", updatedAt: 0, value: { targetId: "m-video", role: "cover", dataUrl: png } },
    { id: "yt-1-materials-ru", kind: "youtube-materials", updatedAt: 0, value: { mediaId: "m-video", language: "ru" } },
    { id: "yt-1-materials-de", kind: "youtube-materials", updatedAt: 0, value: { mediaId: "m-video", language: "de" } },
    { id: "yt-1-ch-0", kind: "chapter", updatedAt: 0, value: { mediaId: "m-video", start: 0, end: 610, title: "Вступление" } },
    { id: "yt-1-ch-1", kind: "chapter", updatedAt: 0, value: { mediaId: "m-video", start: 609.98, end: 5410, title: "Шлока 2.13" } },
    { id: "source-channel", kind: "source", updatedAt: time, value: { title: "Лектор", url: "https://www.youtube.com/channel/UC1a2b3c4d5e6f7g8h9i0j1k/videos", sourceType: "channel", feed: { subscription: { enabled: true, intervalHours: 24, autoDownload: "audio", quality: 720 }, playlistId: "pl-managed", items: [{ mediaId: "m-video", index: 1 }] } } },
    { id: "pl-managed", kind: "playlist", updatedAt: time, value: { title: "Лектор", mediaIds: ["m-video"], sourceId: "source-channel" } },
    { id: "pl-own", kind: "playlist", updatedAt: time, value: { title: "Гита, курс", mediaIds: ["m-file", "m-video"] } },
    { id: "fx-one", kind: "audio-effects", updatedAt: time, value: { mediaId: "m-video", settings: { ...defaultAudioEffects, tapeRate: 104, compressor: { enabled: true, thresholdDb: -24, ratio: 3, attackMs: 10, releaseMs: 180 } } } },
    { id: "playback-settings", kind: "settings", updatedAt: time, value: { speed: 1.25, backward: 10, forward: 30 } },
  ];
  return validateLibrary({ schemaVersion: 1, records });
}
const convert = (sql: Sql, value: Library, options = {}) => transaction(sql, () => convertLibrary(sql, value, options));

test("each record kind goes to its table or file", () => {
  const sql = memory(), result = convert(sql, library(), { progressIds: new Set(["p-own"]), sleeps: { "m-video": [1830, 2410] } });
  expect(sql.all("SELECT provider, ext, title, album, author, duration, flags, chain, pos, materials, changed FROM media ORDER BY id")).toEqual([
    { provider: 2, ext: "dQw4w9WgXcQ", title: "Лекция 12", album: "Курс", author: "Лектор", duration: 5410, flags: 2, chain: 1, pos: 18342, materials: 1 + 4, changed: 1797558400 },
    { provider: 1, ext: "gita_2_13-48213344", title: "gita_2_13", album: null, author: null, duration: 3022, flags: 5, chain: null, pos: 0, materials: 0, changed: 1797558500 },
  ]);
  const listening = sql.all<{ media: number; heat: Uint8Array; sleeps: Uint8Array }>("SELECT * FROM listening");
  expect([...listening[0].heat]).toEqual([1, 2, 1]);
  expect(decodeSleeps(listening[0].sleeps)).toEqual([1830, 2410]);
  expect(sql.all("SELECT * FROM bookmark")).toEqual([{ media: 1, time: 1200, label: "про душу / важно", added: 1797558400, changed: 1797558400 }]);
  expect(sql.all("SELECT media, time, text, quote, added FROM note ORDER BY id")).toEqual([{ media: 1, time: 1, text: "мысль", quote: "Первая", added: 1797558400 }, { media: 1, time: 7, text: "другая", quote: null, added: 1797558401 }]);
  expect(sql.all("SELECT media, original, edited FROM description")).toEqual([{ media: 1, original: "Описание", edited: "Моё описание" }]);
  expect(sql.all("SELECT media, ext, author, text, posted FROM comment")).toEqual([{ media: 1, ext: "UgxK3", author: "@имя", text: "Спасибо за лекцию", posted: null }]);
  expect(sql.all("SELECT start, title FROM chapter")).toEqual([{ start: 0, title: "Вступление" }, { start: 610, title: "Шлока 2.13" }]);
  expect(sql.all("SELECT provider, ext, kind, title, flags, every, quality, playlist FROM source")).toEqual([{ provider: 4, ext: "UC1a2b3c4d5e6f7g8h9i0j1k", kind: 2, title: "Лектор", flags: 5, every: 24, quality: 720, playlist: 1 }]);
  expect(sql.all("SELECT * FROM playlist")).toEqual([{ id: 1, provider: 4, ext: "UC1a2b3c4d5e6f7g8h9i0j1k", title: "Лектор", changed: 1797558400 }, { id: 2, provider: null, ext: null, title: "Гита, курс", changed: 1797558400 }]);
  expect(sql.all("SELECT * FROM playlist_item ORDER BY playlist, pos")).toEqual([{ playlist: 1, pos: 1, media: 1 }, { playlist: 2, pos: 1, media: 2 }, { playlist: 2, pos: 2, media: 1 }]);
  expect(sql.all("SELECT chain, pos, type, flags, params FROM effect")).toEqual([{ chain: 1, pos: 1, type: 1, flags: 1, params: "rate=104" }, { chain: 1, pos: 2, type: 3, flags: 1, params: "thr=-24 ratio=3 att=10 rel=180" }]);
  expect(result.settings).toEqual({ speed: 1.25, backward: 10, forward: 30 });
  expect(result.files.map(file => `${file.folder}/${file.name}`).sort()).toEqual(["covers/yt-dQw4w9WgXcQ.png", "subs/yt-dQw4w9WgXcQ.ru.yt.edited.srt", "subs/yt-dQw4w9WgXcQ.ru.yt.srt", "subs/yt-dQw4w9WgXcQ.und.whisper.srt"]);
  const subtitles = result.files.find(file => file.name === "yt-dQw4w9WgXcQ.ru.yt.srt")!.data as string;
  expect(subtitles).toBe("1\n00:00:01,000 --> 00:00:02,500\nПервая строка\nвторая\n");
  expect(parseSubtitles(subtitles)).toEqual([{ start: 1, end: 2.5, text: "Первая строка\nвторая" }]);
  expect(result.skipped).toEqual([{ id: "n-list", kind: "note", reason: "no-place" }]);
});

test("a second conversion of the same library adds nothing", () => {
  const sql = memory(), tables = ["media", "bookmark", "note", "comment", "chapter", "playlist", "playlist_item", "source", "effect_chain", "effect", "listening", "description"];
  const contents = () => tables.map(table => sql.all(`SELECT * FROM ${table}`));
  convert(sql, library()); const first = contents();
  convert(sql, library());
  expect(contents()).toEqual(first);
});

test("two libraries become one: the later change wins and lists are joined", () => {
  const sql = memory();
  convert(sql, library(), { progressIds: new Set(["p-own"]) });
  const other = validateLibrary({ schemaVersion: 1, records: [
    { id: "s", kind: "source", updatedAt: time, value: { title: "New title", url: video, sourceType: "video" } },
    { id: "m-new", kind: "media", updatedAt: time + 60000, value: { title: "New title", mediaType: "video", file: null, sourceId: "s" } },
    { id: "m-third", kind: "media", updatedAt: time, value: { title: "Third", mediaType: "audio", file: { name: "third.mp3", size: 3, lastModified: 1 }, sourceId: null } },
    { id: "p", kind: "progress", updatedAt: time + 60000, value: { mediaId: "m-new", position: 2000, duration: 0, completed: true } },
    { id: "b", kind: "bookmark", updatedAt: time, value: { mediaId: "m-new", time: 50, label: "other" } },
    { id: "pl", kind: "playlist", updatedAt: time, value: { title: "Гита, курс", mediaIds: ["m-new", "m-third"] } },
  ] });
  const result = convert(sql, other);
  expect(result.media.get("m-new")).toBe(1);
  expect(sql.all("SELECT title, author, duration, flags, chain, pos FROM media WHERE id = 1")).toEqual([{ title: "New title", author: "Лектор", duration: 5410, flags: 3, chain: 1, pos: 20000 }]);
  expect(sql.all("SELECT time FROM bookmark")).toEqual([{ time: 50 }, { time: 1200 }]);
  expect(sql.all("SELECT pos, media FROM playlist_item WHERE playlist = 2 ORDER BY pos")).toEqual([{ pos: 1, media: 2 }, { pos: 2, media: 1 }, { pos: 3, media: result.media.get("m-third") }]);
});

test("removed records keep a deletion mark with the new key", () => {
  const sql = memory(), previous = library();
  const revision = (counter: number) => ({ changeId: `d${"a".repeat(32)}-${counter}`, clock: { [`d${"a".repeat(32)}`]: counter } });
  const mark = (id: string, kind: LibraryRecord["kind"], counter: number) => ({ id, kind, deletedAt: time, revision: revision(counter) });
  const current = validateLibrary({ schemaVersion: 1, records: previous.records.filter(record => record.id !== "m-file" && !["p-file", recordingStateId("m-file"), "pl-own", "b-one"].includes(record.id)), tombstones: [mark("m-file", "media", 1), mark("b-one", "bookmark", 2), mark("pl-own", "playlist", 3), mark("unknown", "media", 4)] });
  const result = convert(sql, current, { previous });
  // The bookmark at 1200 is still there with another record, so it is not deleted.
  expect(sql.all("SELECT provider, ext, what, at FROM deleted ORDER BY what")).toEqual([{ provider: 1, ext: "gita_2_13-48213344", what: 0, at: 1797558400 }, { provider: null, ext: "Гита, курс", what: 2, at: 1797558400 }]);
  expect(result.skipped).toContainEqual({ id: "unknown", kind: "media", reason: "no-key" });
});

test("variants, damaged subtitles and recordings without a file or address are not lost silently", () => {
  const sql = memory();
  const media = (id: string, title = "Один"): LibraryRecord => ({ id, kind: "media", updatedAt: time, value: { title, mediaType: "audio", file: null, sourceId: null } });
  const result = convert(sql, { schemaVersion: 1, records: [media("m-one"), media("m-one", "Вариант"), media("m-two"), { id: "t", kind: "text", updatedAt: 0, value: { targetId: "m-one", role: "subtitle", language: "ru", original: "not subtitles", edited: null, cues: [] } }] });
  expect(sql.all("SELECT ext, title FROM media")).toEqual([{ ext: "один-0", title: "Один" }, { ext: "один-0-2", title: "Один" }]);
  expect(result.skipped).toEqual([{ id: "m-one", kind: "media", reason: "variant" }, { id: "t", kind: "text", reason: "damaged-text" }]);
});

test("two description records of one recording become one without a repeated text", () => {
  const description = (id: string, original: string, edited: string | null): LibraryRecord => ({ id, kind: "text", updatedAt: time, value: { targetId: "m-file", role: "description", language: "", original, edited, cues: [] } });
  const saved = (...items: LibraryRecord[]) => { const sql = memory(), plain = library(); convert(sql, { ...plain, records: [...plain.records, ...items] }); return sql.all("SELECT original, edited FROM description WHERE media = 2"); };
  expect(saved(description("d-one", "A", "A2"), description("d-two", "A", null))).toEqual([{ original: "A", edited: "A2" }]);
  expect(saved(description("d-one", "A", null), description("d-two", "A", "A2"))).toEqual([{ original: "A", edited: "A2" }]);
  expect(saved(description("d-one", "A", null), description("d-two", "A", null))).toEqual([{ original: "A", edited: null }]);
  expect(saved(description("d-one", "A", null), description("d-two", "B", null))).toEqual([{ original: "A", edited: "A\n\nB" }]);
});

test("a tape rate kept by the player becomes an effect when the library has none", () => {
  const sql = memory(), plain = library();
  convert(sql, { ...plain, records: plain.records.filter(record => record.kind !== "audio-effects") }, { tapeRates: { "m-file": 96, "m-video": 100 } });
  expect(sql.all("SELECT params FROM effect JOIN media ON media.chain = effect.chain WHERE media.id = 2")).toEqual([{ params: "rate=96" }]);
  expect(sql.all("SELECT count(*) AS count FROM effect")).toEqual([{ count: 1 }]);
});

test("one record that cannot be converted is left out of a move, but an error of the database stops it", () => {
  const plain = library(), broken: LibraryRecord = { id: "i-broken", kind: "image", updatedAt: 0, value: { targetId: "m-file", role: "cover", dataUrl: "not a picture" } }, damaged = { ...plain, records: [...plain.records, broken] };
  expect(() => convert(memory(), damaged)).toThrow();
  const result = convert(memory(), damaged, { keepGoing: true });
  expect(result.media.size).toBe(convert(memory(), plain).media.size);
  expect(result.skipped).toContainEqual({ id: "i-broken", kind: "image", reason: "failed" });
  const sql = memory(), full: Sql = { ...sql, run: (text, ...values) => { if (text.startsWith("INSERT INTO bookmark")) throw new Error("disk is full"); sql.run(text, ...values); } };
  expect(() => convert(full, plain, { keepGoing: true })).toThrow("disk is full");
  expect(sql.all("SELECT id FROM media")).toEqual([]);
});

test("comments keep every link that is not their own, and equal words of two people are two comments", () => {
  const sql = memory(), plain = library(), comment = (id: string, original: string, edited: string | null = null): LibraryRecord => ({ id, kind: "text", updatedAt: 0, value: { targetId: "m-file", role: "comment", language: "", original, edited, cues: [] } });
  const result = convert(sql, { ...plain, records: [...plain.records, comment("one", `@a\nThanks\n\n${video}&lc=A`), comment("two", `@b\nThanks\n\n${video}&lc=B`), comment("three", "@c\nLook\n\nhttps://example.org/page"), comment("four", "@d\nBad\n\nhttps://[bad"), comment("five", `@e\nOld\n\n${video}&lc=E`, "@e\nNew\n\nhttps://example.org/other")] });
  expect(sql.all("SELECT ext, author, text FROM comment WHERE media = 2 ORDER BY id")).toEqual([
    { ext: "A", author: "@a", text: "Thanks" }, { ext: "B", author: "@b", text: "Thanks" }, { ext: null, author: "@c", text: "Look\n\nhttps://example.org/page" }, { ext: null, author: "@d", text: "Bad\n\nhttps://[bad" }, { ext: "E", author: "@e", text: "New\n\nhttps://example.org/other" },
  ]);
  expect(result.withoutCommentId).toBe(2);
});

test("the first usable variant of a record is the active one, and only real losses are counted", () => {
  const bookmark = (id: string, time: unknown): LibraryRecord => ({ id, kind: "bookmark", updatedAt: 0, value: { mediaId: "m-file", time, label: "" } } as LibraryRecord), note = { id: "b-one", kind: "note", updatedAt: 0, value: { targetId: "m-file", text: "words", time: null } } as LibraryRecord;
  const valid = usableRecords({ schemaVersion: 1, records: [library().records.find(record => record.id === "m-file")!, bookmark("b-one", 1), bookmark("b-one", 2)] });
  expect(valid.library.records.map(record => record.value)).toEqual([expect.anything(), { mediaId: "m-file", time: 1, label: "" }]);
  expect([valid.left, valid.superseded]).toEqual([[], [{ id: "b-one", kind: "bookmark", reason: "variant" }]]);
  // A damaged second variant loses nothing. A damaged first one does, and the next one is used. Another kind with the same ID is another record.
  const damaged = usableRecords({ schemaVersion: 1, records: [bookmark("b-one", 1), bookmark("b-one", "late"), bookmark("b-two", "late"), bookmark("b-two", 2), note] });
  expect(damaged.library.records).toEqual([bookmark("b-one", 1), bookmark("b-two", 2)]);
  expect(damaged.left).toEqual([{ id: "b-two", kind: "bookmark", reason: "damaged" }, { id: "b-one", kind: "note", reason: "same-id" }]);
  expect(damaged.superseded).toEqual([{ id: "b-one", kind: "bookmark", reason: "variant" }]);
});
