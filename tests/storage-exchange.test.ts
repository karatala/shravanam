import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { itemCode, providerId, renameMedia } from "../src/data/db/codes";
import { fileCodes, fillSnapshot, mergeSnapshot, snapshotDevice, validDeviceName } from "../src/data/db/exchange";
import { decodeSleeps, encodeSleeps } from "../src/data/db/listening";
import { localTables, openSchema, syncedTables, transaction, type Sql, type SqlValue } from "../src/data/db/schema";

function memory(): Sql {
  const database = new Database(":memory:");
  const sql: Sql = { exec: text => { database.exec(text); }, run: (text, ...values) => { database.query(text).run(...values); }, all: <Row>(text: string, ...values: SqlValue[]) => database.query(text).all(...values) as Row[] };
  openSchema(sql);
  return sql;
}
const merge = (sql: Sql, other: Sql, keep?: number) => transaction(sql, () => mergeSnapshot(sql, other, keep));
const lastId = (sql: Sql) => sql.all<{ id: number }>("SELECT last_insert_rowid() AS id")[0].id;
function addMedia(sql: Sql, ext: string, changed: number, fields: Record<string, SqlValue> = {}, provider = 2) {
  const row = { provider, ext, title: ext, changed, ...fields };
  sql.run(`INSERT INTO media (${Object.keys(row).join(", ")}) VALUES (${Object.keys(row).map(() => "?").join(", ")})`, ...Object.values(row));
  return lastId(sql);
}
const mark = (sql: Sql, provider: number | null, ext: string, what: number, at: number) => sql.run("INSERT OR REPLACE INTO deleted VALUES (?, ?, ?, ?)", provider, ext, what, at);
/** The library without row numbers, which differ between devices. */
function facts(sql: Sql) {
  const codes = new Map(sql.all<{ id: number; code: string }>("SELECT id, code FROM provider").map(row => [row.id, row.code])), key = (provider: number | null, ext: string) => `${provider === null ? "" : codes.get(provider)}-${ext}`;
  const media = new Map(sql.all<{ id: number; provider: number; ext: string }>("SELECT id, provider, ext FROM media WHERE changed > 0").map(row => [row.id, key(row.provider, row.ext)]));
  const languages = sql.all<{ id: number; code: string }>("SELECT id, code FROM lang");
  const rows = (table: string) => sql.all<Record<string, SqlValue>>(`SELECT * FROM ${table}`).flatMap(row => {
    const next: Record<string, unknown> = { ...row };
    if ("media" in row) { if (!media.has(row.media as number)) return []; next.media = media.get(row.media as number); }
    if (table === "media") { if (!row.changed) return []; next.chain = sql.all("SELECT pos, type, flags, params FROM effect WHERE chain = ? ORDER BY pos", row.chain); next.materials = languages.filter(item => (row.materials as number) & 2 ** (item.id - 1)).map(item => item.code).sort(); }
    if (table === "listening") next.sleeps = decodeSleeps(row.sleeps as Uint8Array).sort();
    if (table === "playlist") next.items = sql.all<{ media: number }>("SELECT media FROM playlist_item WHERE playlist = ? ORDER BY pos", row.id).map(item => media.get(item.media));
    if (table === "source") next.playlist = row.playlist !== null;
    for (const field of ["provider", "old_provider", "new_provider"]) if (typeof row[field] === "number") next[field] = codes.get(row[field]);
    delete next.id;
    return [JSON.stringify(next, (_key, value) => value instanceof Uint8Array ? [...value] : value)];
  }).sort();
  return Object.fromEntries(["media", "listening", "playlist", "source", "bookmark", "note", "description", "comment", "chapter", "deleted", "renamed"].map(table => [table, rows(table)]));
}
/** Every device reads all others until nothing changes. */
function settle(devices: Sql[]) {
  for (let round = 0; round < 6; round++) if (!devices.flatMap(device => devices.filter(other => other !== device).map(other => merge(device, other))).some(Boolean)) return round;
  throw new Error("The devices do not agree");
}

test("the later change of a recording wins on each device, and listening takes the maximum", () => {
  const first = memory(), second = memory();
  addMedia(second, "other", 5);
  const left = addMedia(first, "a", 100, { title: "Old", pos: 100, duration: 600 }), right = addMedia(second, "a", 200, { title: "New", pos: 900 });
  first.run("INSERT INTO listening VALUES (?, ?, ?)", left, Uint8Array.from([5, 0, 1]), encodeSleeps([10, 20]));
  second.run("INSERT INTO listening VALUES (?, ?, ?)", right, Uint8Array.from([1, 2]), encodeSleeps([30]));
  settle([first, second]);
  expect(facts(first)).toEqual(facts(second));
  expect(first.all("SELECT title, pos, duration, changed FROM media WHERE ext = 'a'")).toEqual([{ title: "New", pos: 900, duration: 600, changed: 200 }]);
  const heard = second.all<{ heat: Uint8Array; sleeps: Uint8Array }>("SELECT heat, sleeps FROM listening")[0];
  expect([...heard.heat]).toEqual([5, 2, 1]);
  expect(decodeSleeps(heard.sleeps)).toEqual([10, 20, 30]);
  expect(merge(first, second)).toBe(false);
});

test("a rewind that is later than the other device stays, and a recording from a list replaces nothing", () => {
  const first = memory(), second = memory();
  addMedia(first, "a", 300, { pos: 50 }); addMedia(second, "a", 200, { pos: 9000 });
  addMedia(first, "b", 100, { pos: 700, title: "Mine" }); addMedia(second, "b", 999, { flags: 8, title: "From a list" });
  settle([first, second]);
  for (const sql of [first, second]) expect(sql.all("SELECT ext, title, pos FROM media ORDER BY ext")).toEqual([{ ext: "a", title: "a", pos: 50 }, { ext: "b", title: "Mine", pos: 700 }]);
});

test("two changes of the same second give the same result on each device", () => {
  const first = memory(), second = memory();
  const left = addMedia(first, "a", 100, { title: "One" }), right = addMedia(second, "a", 100, { title: "Two" });
  first.run("INSERT INTO bookmark VALUES (?, 5, 'x', 1, 7)", left); second.run("INSERT INTO bookmark VALUES (?, 5, 'y', 2, 7)", right);
  settle([first, second]);
  expect(facts(first)).toEqual(facts(second));
});

test("a removal reaches the other device, and a later change brings the item back", () => {
  const first = memory(), second = memory(), ids = [first, second].map(sql => { const id = addMedia(sql, "a", 100); addMedia(sql, "b", 100); addMedia(sql, "c", 100); sql.run("INSERT INTO bookmark VALUES (?, 5, '', 1, 50)", id); sql.run("INSERT INTO bookmark VALUES (?, 6, '', 1, 50)", id); return id; });
  first.run("DELETE FROM media WHERE ext IN ('b', 'c')"); mark(first, 2, "b", 0, 200); mark(first, 2, "c", 0, 200);
  first.run("DELETE FROM bookmark WHERE time = 5"); mark(first, 2, "a@5", 4, 200);
  second.run("UPDATE media SET changed = 300, title = 'Edited' WHERE ext = 'c'");
  settle([first, second]);
  for (const sql of [first, second]) {
    expect(sql.all("SELECT ext FROM media ORDER BY ext")).toEqual([{ ext: "a" }, { ext: "c" }]);
    expect(sql.all("SELECT time FROM bookmark")).toEqual([{ time: 6 }]);
    expect(sql.all("SELECT ext FROM deleted ORDER BY ext")).toEqual([{ ext: "a@5" }, { ext: "b" }]);
  }
  expect(ids).toEqual([1, 1]);
  // A third device with the old library does not bring the removed items back.
  const third = memory(); const old = addMedia(third, "b", 100); third.run("INSERT INTO bookmark VALUES (?, 5, '', 1, 1)", old);
  settle([first, second, third]);
  for (const sql of [first, second, third]) expect(sql.all("SELECT ext FROM media ORDER BY ext")).toEqual([{ ext: "a" }, { ext: "c" }]);
});

test("a removal keeps a downloaded file of this device, and waits for the open recording", () => {
  const first = memory(), second = memory(), id = addMedia(first, "a", 100, { pos: 30 });
  first.run("INSERT INTO media_file (media, kind, status, path) VALUES (?, 1, 1, 'downloads/a.m4a')", id);
  mark(second, 2, "a", 0, 200);
  expect(merge(first, second, id)).toBe(false);
  expect(first.all("SELECT pos FROM media")).toEqual([{ pos: 30 }]);
  expect(merge(first, second)).toBe(true);
  expect(first.all("SELECT id, ext, pos, changed FROM media")).toEqual([{ id, ext: "a", pos: 0, changed: 0 }]);
  expect(first.all("SELECT path FROM media_file")).toEqual([{ path: "downloads/a.m4a" }]);
  expect(facts(first)).toEqual(facts(second));
});

test("a recognized file joins the recording that has the new key", () => {
  const first = memory(), second = memory();
  const file = addMedia(first, "talk-5", 100, { pos: 10 }, 1), twin = addMedia(second, "talk-5", 90, {}, 1), online = addMedia(second, "video", 300, { pos: 70 });
  second.run("INSERT INTO bookmark VALUES (?, 5, 'file', 1, 1)", twin); second.run("INSERT INTO bookmark VALUES (?, 9, 'online', 1, 1)", online);
  second.run("INSERT INTO media_file (media, status, path) VALUES (?, 1, 'D:/talk.mp3')", twin);
  second.run("INSERT INTO queue VALUES (0, ?)", twin);
  renameMedia(first, file, 2, "video", 200);
  settle([first, second]);
  expect(facts(first)).toEqual(facts(second));
  expect(second.all("SELECT ext, pos FROM media")).toEqual([{ ext: "video", pos: 70 }]);
  expect(second.all("SELECT label FROM bookmark ORDER BY time")).toEqual([{ label: "file" }, { label: "online" }]);
  expect(second.all("SELECT media FROM media_file")).toEqual([{ media: online }]);
  expect(second.all("SELECT media FROM queue")).toEqual([{ media: online }]);
  expect([...fileCodes(second).renamed.keys()]).toEqual([itemCode("file", "talk-5")]);
});

test("site numbers and languages can differ between devices", () => {
  const first = memory(), second = memory();
  first.run("INSERT INTO lang (code) VALUES ('de')"); second.run("INSERT INTO lang (code) VALUES ('fr')"); second.run("INSERT INTO lang (code) VALUES ('de')");
  providerId(first, "one", "https://one.org/{ext}");
  const site = providerId(second, "two", "https://two.org/{ext}");
  addMedia(first, "7", 5, { materials: 4 }, providerId(first, "two", "https://two.org/{ext}")); addMedia(second, "7", 5, { materials: 8 + 4 }, site);
  settle([first, second]);
  expect(facts(first)).toEqual(facts(second));
  expect(first.all("SELECT ext FROM media")).toHaveLength(1);
});

test("the snapshot has only the tables that travel, without rows of downloads", () => {
  const sql = memory(), id = addMedia(sql, "a", 100), download = addMedia(sql, "b", 0);
  sql.run("INSERT INTO media_file (media, kind, path) VALUES (?, 1, 'C:/private/b.m4a')", download);
  sql.run("INSERT INTO bookmark VALUES (?, 5, '', 1, 1)", id);
  sql.exec("ATTACH ':memory:' AS snapshot");
  fillSnapshot(sql);
  const names = sql.all<{ name: string }>("SELECT name FROM snapshot.sqlite_master WHERE type = 'table'").map(row => row.name);
  expect(names.sort()).toEqual([...syncedTables].sort());
  for (const name of localTables) expect(names).not.toContain(name);
  expect(sql.all("SELECT ext FROM snapshot.media")).toEqual([{ ext: "a" }]);
  expect(sql.all("PRAGMA snapshot.user_version")).toEqual([{ user_version: 1 }]);
});

test("device names are safe file names", () => {
  for (const name of ["home-pc", "Мой компьютер", "nick.phone 2"]) expect(validDeviceName(name)).toBe(true);
  for (const name of ["", "a/b", "..", ".hidden", "con", "COM1", "name.", "a".repeat(41), 5]) expect(validDeviceName(name)).toBe(false);
  expect(snapshotDevice("home-pc.db")).toBe("home-pc");
  expect(snapshotDevice(".home-pc.db")).toBeNull();
});

test("random work on three devices always ends in the same library, in any order", () => {
  for (let seed = 1; seed <= 150; seed++) {
    let state = seed * 7919;
    const random = (count: number) => { state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff; return (state >> 8) % count; };
    const devices = [memory(), memory(), memory()];
    let clock = 1000;
    for (let step = 0; step < 60; step++) {
      const sql = devices[random(3)], ext = "abcd"[random(4)], now = clock += random(2), time = random(3);
      const row = sql.all<{ id: number; provider: number; changed: number }>("SELECT id, provider, changed FROM media WHERE ext = ?", ext)[0];
      const next = (saved = 0) => Math.max(now, saved + 1), at = (key: string, what: number, provider: number | null = 2) => sql.all<{ at: number }>("SELECT at FROM deleted WHERE ext = ? AND what = ? AND provider IS ?", key, what, provider)[0]?.at ?? 0, unmark = (key: string, what: number, provider: number | null = 2) => sql.run("DELETE FROM deleted WHERE ext = ? AND what = ? AND provider IS ?", key, what, provider);
      switch (random(10)) {
        case 0: case 1: if (row) sql.run("UPDATE media SET pos = ?, title = ?, changed = ?, flags = 0 WHERE id = ?", random(100), `t${random(5)}`, next(row.changed), row.id); else { addMedia(sql, ext, Math.max(now, at(ext, 0)), { flags: random(2) * 8 }); unmark(ext, 0); } break;
        case 2: if (row) { sql.run("DELETE FROM media WHERE id = ?", row.id); mark(sql, 2, ext, 0, next(row.changed)); } break;
        case 3: case 4: if (row) { const saved = sql.all<{ changed: number }>("SELECT changed FROM bookmark WHERE media = ? AND time = ?", row.id, time)[0], key = `${ext}@${time}`; sql.run("INSERT OR REPLACE INTO bookmark VALUES (?, ?, ?, 1, ?)", row.id, time, `l${random(4)}`, saved ? next(saved.changed) : Math.max(now, at(key, 4))); unmark(key, 4); } break;
        case 5: if (row) { const saved = sql.all<{ changed: number }>("SELECT changed FROM bookmark WHERE media = ? AND time = ?", row.id, time)[0]; if (saved) { sql.run("DELETE FROM bookmark WHERE media = ? AND time = ?", row.id, time); mark(sql, 2, `${ext}@${time}`, 4, next(saved.changed)); } } break;
        case 6: { const saved = sql.all<{ id: number; changed: number }>("SELECT id, changed FROM playlist WHERE title = 'L'")[0]; let id = saved?.id; if (!saved) { sql.run("INSERT INTO playlist (title, changed) VALUES ('L', ?)", Math.max(now, at("L", 2, null))); id = lastId(sql); unmark("L", 2, null); } else sql.run("UPDATE playlist SET changed = ? WHERE id = ?", next(saved.changed), saved.id); sql.run("DELETE FROM playlist_item WHERE playlist = ?", id!); if (row) sql.run("INSERT INTO playlist_item VALUES (?, 1, ?)", id!, row.id); break; }
        case 7: { const saved = sql.all<{ id: number; changed: number }>("SELECT id, changed FROM playlist WHERE title = 'L'")[0]; if (saved) { sql.run("DELETE FROM playlist WHERE id = ?", saved.id); mark(sql, null, "L", 2, next(saved.changed)); } break; }
        case 8: if (row) sql.run("INSERT OR REPLACE INTO listening VALUES (?, ?, x'')", row.id, Uint8Array.from([random(9), random(9)])); break;
        default: merge(sql, devices[random(3)]);
      }
    }
    settle(devices);
    const [first, second, third] = devices.map(facts);
    expect({ seed, ...second }).toEqual({ seed, ...first });
    expect({ seed, ...third }).toEqual({ seed, ...first });
  }
}, 60000);

test("a removal mark of an unknown kind removes nothing and travels on", () => {
  const first = memory(), second = memory();
  first.run("INSERT INTO playlist (provider, ext, title, changed) VALUES (2, 'abc@15', 'List', 10)");
  first.run("INSERT INTO playlist (provider, ext, title, changed) VALUES (NULL, NULL, 'abc@15', 10)");
  mark(second, 2, "abc@15", 99, 500);
  merge(first, second);
  expect(first.all("SELECT title FROM playlist ORDER BY id")).toEqual([{ title: "List" }, { title: "abc@15" }]);
  expect(first.all("SELECT ext, what, at FROM deleted")).toEqual([{ ext: "abc@15", what: 99, at: 500 }]);
  expect(merge(first, second)).toBe(false);
});

test("A-B segments travel, the later change wins, a removal travels, and a snapshot without the table changes nothing", () => {
  const first = memory(), second = memory();
  const left = addMedia(first, "a", 100), right = addMedia(second, "a", 100);
  first.run("INSERT INTO segment VALUES (?, 10, 50, '', 1000, 1000)", left);
  settle([first, second]);
  expect(second.all("SELECT start, stop, label, added, changed FROM segment")).toEqual([{ start: 10, stop: 50, label: "", added: 1000, changed: 1000 }]);
  second.run("UPDATE segment SET start = 20, label = 'Moved', changed = 1100 WHERE media = ?", right);
  settle([first, second]);
  expect(first.all("SELECT start, stop, label FROM segment")).toEqual([{ start: 20, stop: 50, label: "Moved" }]);
  first.run("DELETE FROM segment"); mark(first, 2, "a@1000", 7, 1200);
  settle([first, second]);
  expect(second.all("SELECT count(*) AS count FROM segment")).toEqual([{ count: 0 }]);
  expect(facts(first)).toEqual(facts(second));
  // A device of an earlier version has no segment table.
  const old = memory(); old.exec("DROP TABLE segment"); addMedia(old, "a", 100);
  first.run("INSERT INTO segment VALUES (?, 10, 50, '', 2000, 2000)", left);
  expect(() => merge(first, old)).not.toThrow();
  expect(first.all("SELECT count(*) AS count FROM segment")).toEqual([{ count: 1 }]);
});
