import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { defaultAudioEffects } from "../src/audio-effects";
import { codeFileName, coverFileName, fileExt, itemCode, itemUrl, languageBit, languageId, parseSubtitleFileName, providerId, renameMedia, subtitleFileName } from "../src/data/db/codes";
import { effectRows, effectSettings } from "../src/data/db/effects";
import { collectionIdentity, recordingIdentity } from "../src/data/db/identity";
import { addHeat, addSleep, decodeSleeps, encodeSleeps, mergeHeat, mergeSleeps } from "../src/data/db/listening";
import { databaseVersion, localTables, openSchema, sourceKinds, syncedTables, transaction, type Sql, type SqlValue } from "../src/data/db/schema";

function memory(): Sql {
  const database = new Database(":memory:");
  return { exec: sql => { database.exec(sql); }, run: (sql, ...values) => { database.query(sql).run(...values); }, all: <Row>(sql: string, ...values: SqlValue[]) => database.query(sql).all(...values) as Row[] };
}
const addMedia = (sql: Sql, provider: number, ext: string) => { sql.run("INSERT INTO media (provider, ext, title) VALUES (?, ?, ?)", provider, ext, ext); return sql.all<{ id: number }>("SELECT last_insert_rowid() AS id")[0].id; };

test("the schema has every planned table, opens again and refuses a newer format", () => {
  const sql = memory();
  openSchema(sql); openSchema(sql);
  const names = new Set(sql.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").map(row => row.name));
  for (const name of [...syncedTables, ...localTables]) expect(names.has(name)).toBe(true);
  expect(sql.all("PRAGMA user_version")).toEqual([{ user_version: databaseVersion }]);
  expect(sql.all<{ code: string }>("SELECT code FROM provider ORDER BY id").map(row => row.code)).toEqual(["file", "yt", "ytpl", "ytch", "web"]);
  sql.exec("PRAGMA user_version = 99");
  expect(() => openSchema(sql)).toThrow("format 99");
});

test("a database without the error column gets it and keeps its files", () => {
  const sql = memory(); openSchema(sql);
  sql.run("INSERT INTO media_file (media, path) VALUES (?, 'downloads/a.m4a')", addMedia(sql, 2, "dQw4w9WgXcQ"));
  sql.exec("ALTER TABLE media_file DROP COLUMN error");
  openSchema(sql); openSchema(sql);
  expect(sql.all("SELECT path, error FROM media_file")).toEqual([{ path: "downloads/a.m4a", error: null }]);
});

test("a removed recording takes its own rows with it, and a failed transaction changes nothing", () => {
  const sql = memory(); openSchema(sql);
  const media = addMedia(sql, 2, "dQw4w9WgXcQ");
  sql.run("INSERT INTO bookmark VALUES (?, 1200, 'name', 1, 1)", media);
  sql.run("INSERT INTO playlist (title) VALUES ('Course')");
  sql.run("INSERT INTO playlist_item VALUES (1, 1, ?)", media);
  sql.run("INSERT INTO media_file (media, path) VALUES (?, 'cache/a.m4a')", media);
  expect(() => addMedia(sql, 2, "dQw4w9WgXcQ")).toThrow();
  expect(() => transaction(sql, () => { sql.run("DELETE FROM media"); throw new Error("stop"); })).toThrow("stop");
  expect(sql.all("SELECT media FROM bookmark")).toHaveLength(1);
  sql.run("DELETE FROM media WHERE id = ?", media);
  for (const table of ["bookmark", "playlist_item", "media_file"]) expect(sql.all(`SELECT * FROM ${table}`)).toEqual([]);
  expect(sql.all("SELECT title FROM playlist")).toEqual([{ title: "Course" }]);
});

test("subtitle text can be searched", () => {
  const sql = memory(); openSchema(sql);
  sql.run("INSERT INTO subs_search (text, media, file, start) VALUES ('Душа вечна', 1, 'a.srt', 610)");
  expect(sql.all("SELECT media, start FROM subs_search WHERE subs_search MATCH 'душа'")).toEqual([{ media: 1, start: 610 }]);
});

test("codes, addresses and file names have the planned form", () => {
  expect(itemCode("yt", "dQw4w9WgXcQ")).toBe("yt-dQw4w9WgXcQ");
  expect(itemUrl("https://youtube.com/watch?v={ext}", "a$&b")).toBe("https://youtube.com/watch?v=a$&b");
  expect(fileExt("Gita 2_13.mp3", 48213344)).toBe("gita_2_13-48213344");
  expect(fileExt("Лекция 2.13.MP3", 5)).toBe("лекция_2.13-5");
  expect(fileExt("й.mp3".normalize("NFD"), 5)).toBe(fileExt("й.mp3", 5));
  expect(fileExt("a".repeat(100) + ".mp3", 7)).toBe("a".repeat(60) + "-7");
  expect(fileExt("a:b?.mp3", 7)).toBe("a_b_-7");
  expect(coverFileName("yt-dQw4w9WgXcQ", "jpg")).toBe("yt-dQw4w9WgXcQ.jpg");
  const first = codeFileName("web-https://example.org/a?b"), second = codeFileName("web-https://example.org/a*b");
  expect(first).toMatch(/^[^<>:"/\\|?*]+$/); expect(first).not.toBe(second);
});

test("subtitle names keep language, origin and the edited mark", () => {
  const names = [subtitleFileName("yt", "dQw4w9WgXcQ", "ru", 0), subtitleFileName("yt", "dQw4w9WgXcQ", "en", 1), subtitleFileName("yt", "dQw4w9WgXcQ", "ru", 2, true), subtitleFileName("file", "лекция_2.13-5", "zh-Hans", 3)];
  expect(names).toEqual(["yt-dQw4w9WgXcQ.ru.yt.srt", "yt-dQw4w9WgXcQ.en.auto.srt", "yt-dQw4w9WgXcQ.ru.whisper.edited.srt", "file-лекция_2.13-5.zh-Hans.import.srt"]);
  expect(names.map(parseSubtitleFileName)).toEqual([
    { code: "yt-dQw4w9WgXcQ", language: "ru", origin: 0, edited: false }, { code: "yt-dQw4w9WgXcQ", language: "en", origin: 1, edited: false },
    { code: "yt-dQw4w9WgXcQ", language: "ru", origin: 2, edited: true }, { code: "file-лекция_2.13-5", language: "zh-Hans", origin: 3, edited: false },
  ]);
  expect(subtitleFileName("yt", "a", "", 0)).toBe("yt-a.und.yt.srt");
  expect(parseSubtitleFileName("notes.srt")).toBeNull();
});

test("a recognized file keeps its row, and the old key points to the newest one", () => {
  const sql = memory(); openSchema(sql);
  const media = addMedia(sql, 1, "gita_2_13-48213344"), site = providerId(sql, "audioveda", "https://audioveda.ru/audios/{ext}", 1);
  sql.run("INSERT INTO bookmark VALUES (?, 5, '', 1, 1)", media);
  renameMedia(sql, media, site, "4821", 100);
  renameMedia(sql, media, 2, "dQw4w9WgXcQ", 200);
  expect(sql.all("SELECT provider, ext, changed FROM media WHERE id = ?", media)).toEqual([{ provider: 2, ext: "dQw4w9WgXcQ", changed: 200 }]);
  expect(sql.all("SELECT * FROM renamed ORDER BY old_provider")).toEqual([{ old_provider: 1, old_ext: "gita_2_13-48213344", new_provider: 2, new_ext: "dQw4w9WgXcQ" }, { old_provider: site, old_ext: "4821", new_provider: 2, new_ext: "dQw4w9WgXcQ" }]);
  expect(sql.all("SELECT media FROM bookmark")).toEqual([{ media }]);
  addMedia(sql, 1, "other-1");
  expect(() => renameMedia(sql, media, 1, "other-1", 300)).toThrow("identity");
  renameMedia(sql, media, 1, "gita_2_13-48213344", 400);
  expect(sql.all("SELECT old_ext FROM renamed WHERE old_ext = new_ext")).toEqual([]);
});

test("languages have one bit each", () => {
  const sql = memory(); openSchema(sql);
  expect([languageId(sql, "ru"), languageId(sql, "en"), languageId(sql, "de"), languageId(sql, "de")]).toEqual([1, 2, 3, 3]);
  expect([1, 2, 3].map(languageBit)).toEqual([1, 2, 4]);
});

test("heard spans count in 15 second parts and join by the larger count", () => {
  let heat = addHeat(new Uint8Array(), 0, 45);
  heat = addHeat(heat, 14, 31);
  expect([...heat]).toEqual([1, 2, 1]);
  expect(addHeat(heat, 100, 100)).toBe(heat);
  expect(addHeat(heat, 0, 5)).toBe(heat);
  expect([...mergeHeat(heat, Uint8Array.from([5, 0, 0, 9]))]).toEqual([5, 2, 1, 9]);
  expect(addHeat(Uint8Array.from([255]), 0, 15)[0]).toBe(255);
  expect(addHeat(new Uint8Array(), 0, 3600)).toHaveLength(240);
  expect(addHeat(new Uint8Array(), 0, Number.MAX_SAFE_INTEGER).length).toBe(576000);
});

test("sleep places use two bytes, keep the last five and join the same on both devices", () => {
  expect(Buffer.from(encodeSleeps([1830, 2410])).toString("hex")).toBe("00b700f1");
  expect(decodeSleeps(encodeSleeps([1830, 2410]))).toEqual([1830, 2410]);
  expect(decodeSleeps(addSleep(encodeSleeps([10, 20, 30, 40, 50]), 60))).toEqual([20, 30, 40, 50, 60]);
  expect(decodeSleeps(encodeSleeps([100, 200, 101]))).toEqual([200, 100]);
  const left = encodeSleeps([500, 100, 300]), right = encodeSleeps([200, 400, 600]);
  expect(decodeSleeps(mergeSleeps(left, right))).toEqual([200, 300, 400, 500, 600]);
  expect(mergeSleeps(left, right)).toEqual(mergeSleeps(right, left));
});

test("effects are saved as numbered rows and read back", () => {
  expect(effectRows(defaultAudioEffects)).toEqual([]);
  const power = Array.from({ length: 257 }, (_, idx) => idx === 0 ? 0 : Math.pow(10, -idx / 25));
  const settings = { ...defaultAudioEffects, tapeRate: 104, equalizer: { enabled: true, low: 2, mid: 0, high: -3 }, limiter: { enabled: false, ceilingDb: -2 }, noise: { enabled: true, floorDb: -50, reductionDb: 18, sampleStart: 120.5, sampleEnd: 125, profile: { version: 1 as const, sampleRate: 48000, fftSize: 512 as const, levelDb: -52.5, power } } };
  const rows = effectRows(settings);
  expect(rows.map(({ type, flags, params }) => ({ type, flags, params }))).toEqual([{ type: 1, flags: 1, params: "rate=104" }, { type: 2, flags: 1, params: "low=2 mid=0 high=-3" }, { type: 4, flags: 0, params: "ceil=-2" }, { type: 5, flags: 1, params: "floor=-50 reduce=18 from=120.5 to=125 hz=48000 level=-52.5" }]);
  expect(rows[3].data).toHaveLength(257);
  const read = effectSettings([...rows, { type: 77, flags: 1, params: "new=1", data: null }]);
  const { profile, ...noise } = read.noise, { profile: original, ...expected } = settings.noise;
  expect({ ...read, noise }).toEqual({ ...settings, noise: expected });
  expect(profile!.power[0]).toBe(0);
  for (let idx = 1; idx < 257; idx++) expect(Math.abs(10 * Math.log10(profile!.power[idx] / original.power[idx]))).toBeLessThan(0.26);
  expect(effectSettings([{ type: 1, flags: 1, params: "rate=104 later=7", data: null }]).tapeRate).toBe(104);
  expect(() => effectSettings([{ type: 1, flags: 1, params: "rate=500", data: null }])).toThrow();
});

test("addresses give the provider and its id", () => {
  const recording = (url: string) => { const { provider, ext, template } = recordingIdentity(url); return [provider, ext, itemUrl(template, ext)]; };
  expect(recording("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual(["yt", "dQw4w9WgXcQ", "https://youtube.com/watch?v=dQw4w9WgXcQ"]);
  expect(recording("https://audioveda.ru/audios/4821")).toEqual(["audioveda", "4821", "https://audioveda.ru/audios/4821"]);
  expect(recording("https://example.org/a.mp3?x=1")).toEqual(["web", "https://example.org/a.mp3?x=1", "https://example.org/a.mp3?x=1"]);
  const collection = (url: string, kind: number) => { const { provider, ext } = collectionIdentity(url, kind); return [provider, ext]; };
  expect(collection("https://www.youtube.com/playlist?list=PLx9aBcD123456", sourceKinds.playlist)).toEqual(["ytpl", "PLx9aBcD123456"]);
  expect(collection("https://www.youtube.com/channel/UC1a2b3c4d5e6f7g8h9i0j1k/videos", sourceKinds.channel)).toEqual(["ytch", "UC1a2b3c4d5e6f7g8h9i0j1k"]);
  expect(collection("https://www.youtube.com/@lecturer/videos", sourceKinds.channel)).toEqual(["web", "https://www.youtube.com/@lecturer/videos"]);
  expect(collection("https://audioveda.ru/authors/7", sourceKinds.channel)).toEqual(["audiovedach", "7"]);
  expect(collection("https://audioveda.ru/unions/7", sourceKinds.playlist)).toEqual(["audiovedapl", "7"]);
  expect(collection("https://example.org/feed.xml", sourceKinds.playlist)).toEqual(["web", "https://example.org/feed.xml"]);
});
