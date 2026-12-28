import { codeFileName, identityKey, itemCode, languageBit, languageId, parseSubtitleFileName, type Key } from "./codes";
import { mergeHeat, mergeSleeps } from "./listening";
import { foldLegacyNotes, memoText, type MemoRow } from "./memo";
import { settleText, takeBase } from "./versions";
import { databaseVersion, deletedKinds, hasTable, mediaFileKinds, mediaFlags, syncedTables, type Sql, type SqlValue } from "./schema";

/** STORAGE_PLAN.md section 5 owns the exchange. Each device writes only its own snapshot and reads the others. */
export const deviceNameExample = "home-pc";
/** The device name is a file name on each system. */
export function validDeviceName(value: unknown): value is string {
  // The interpreter of the Android background work cannot read this pattern. Java checks the names there.
  return typeof value === "string" && new RegExp("^[\\p{L}\\p{N}][\\p{L}\\p{N} _.-]{0,39}$", "u").test(value) && !/[ .]$/.test(value) && !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(value);
}
export const snapshotName = (device: string) => `${device}.db`;
/** The section [Shared] of config.ini of one device. */
export const settingsName = (device: string) => `${device}.ini`;
export function settingsDevice(name: string) { const device = name.endsWith(".ini") ? name.slice(0, -4) : ""; return validDeviceName(device) ? device : null; }
export function snapshotDevice(name: string) { const device = name.endsWith(".db") ? name.slice(0, -3) : ""; return validDeviceName(device) ? device : null; }

const mediaTables = new Set(["listening", "playlist_item", "bookmark", "segment", "note", "description", "comment", "chapter", "memo_fold"]);
/** Copies the tables that travel into the empty attached database `snapshot`. The same library always gives the same file. */
export function fillSnapshot(sql: Sql) {
  const names = syncedTables.map(name => `'${name}'`).join(", ");
  sql.exec("BEGIN");
  try {
    for (const item of sql.all<{ sql: string }>(`SELECT sql FROM main.sqlite_master WHERE sql IS NOT NULL AND tbl_name IN (${names}) ORDER BY type DESC, name`)) sql.exec(item.sql.replace(/^CREATE (TABLE|UNIQUE INDEX|INDEX) /, "CREATE $1 snapshot."));
    // A recording that only a download of this device uses is not a part of the library.
    for (const name of syncedTables) sql.exec(`INSERT INTO snapshot.${name} SELECT * FROM main.${name}${name === "media" ? " WHERE changed > 0" : mediaTables.has(name) ? " WHERE media IN (SELECT id FROM main.media WHERE changed > 0)" : name === "memo" ? " WHERE media IS NULL OR media IN (SELECT id FROM main.media WHERE changed > 0)" : ""}`);
    sql.exec("COMMIT");
  } catch (error) { sql.exec("ROLLBACK"); throw error; }
  sql.exec(`PRAGMA snapshot.user_version = ${databaseVersion}`);
}

type ProviderRow = { id: number; code: string; url_template: string | null; rules: number };
type MediaRow = { id: number; provider: number; ext: string; title: string; album: string | null; author: string | null; duration: number; flags: number; chain: number | null; pos: number; materials: number; changed: number };
type SourceRow = { id: number; provider: number; ext: string; kind: number; title: string; flags: number; every: number; quality: number; playlist: number | null; changed: number };
type PlaylistRow = { id: number; provider: number | null; ext: string | null; title: string; changed: number };
type Effect = { pos: number; type: number; flags: number; params: string; data: Uint8Array | null };
type Mark = { provider: number | null; ext: string; what: number; at: number };
type Place = { provider: number; ext: string };

/** A value as text, equal on each device. It decides between two changes of the same second. */
const text = (value: unknown) => JSON.stringify(value, (_key, item) => item instanceof Uint8Array ? [...item] : item);
const later = (incoming: number, saved: number, values: () => [unknown, unknown]) => { if (incoming !== saved) return incoming > saved; const [first, second] = values(); return text(first) > text(second); };
const placeKey = ({ provider, ext }: Place) => `${provider}\0${ext}`;
const effectsOf = (sql: Sql, chain: number | null) => chain === null ? [] : sql.all<Effect>("SELECT pos, type, flags, params, data FROM effect WHERE chain = ? ORDER BY pos", chain);
const childKinds: number[] = [deletedKinds.note, deletedKinds.bookmark, deletedKinds.chapter, deletedKinds.segment];
/** Removal kinds that this version knows. A mark of a newer version is kept and passed on, but it removes nothing here. */
const knownKinds = new Set<number>(Object.values(deletedKinds));

/** Removes a recording from the library. A downloaded file of this device keeps its row, so the download is not lost. */
function removeMedia(sql: Sql, id: number) {
  const downloads = sql.all<Record<string, SqlValue>>("SELECT * FROM media_file WHERE media = ? AND kind <> ?", id, mediaFileKinds.own), row = sql.all<MediaRow>("SELECT * FROM media WHERE id = ?", id)[0];
  sql.run("DELETE FROM effect_chain WHERE name IS NULL AND id = ?", row.chain);
  sql.run("DELETE FROM media WHERE id = ?", id);
  if (!downloads.length) return;
  sql.run("INSERT INTO media (id, provider, ext, title, duration, flags) VALUES (?, ?, ?, ?, ?, ?)", id, row.provider, row.ext, row.title, row.duration, row.flags & mediaFlags.video);
  for (const file of downloads) sql.run(`INSERT INTO media_file (${Object.keys(file).join(", ")}) VALUES (${Object.keys(file).map(() => "?").join(", ")})`, ...Object.values(file));
}

/**
 * Numbers of a join for the person, before and after it. `conflicts` are rows that both sides have with other contents, and `taken` of them come from the other side, because it changed them later.
 * `removedHere` are rows of the other side that this library removed later than their change; `removedByFile` are rows here that the other side removed later.
 */
export type JoinTally = { conflicts: number; taken: number; removedHere: number; removedByFile: number };
export const emptyTally = (): JoinTally => ({ conflicts: 0, taken: 0, removedHere: 0, removedByFile: 0 });
/** `revive`: a row that this library removed comes back with this time in seconds, so the removal on other devices does not remove it again. Only a person who opens a library file chooses this. */
export type MergeOptions = { revive?: number; tally?: JoinTally };

/**
 * Joins the snapshot of another device into the library. The caller owns the transaction, and checks the result before it ends.
 * The later change of a row wins, listening counts take the maximum, and removals and new keys are repeated here. The order of the devices does not matter, and a second run changes nothing.
 * `keep` is the recording that is open now: its removal waits until another one is open.
 */
export function mergeSnapshot(sql: Sql, other: Sql, keep?: number, options: MergeOptions = {}): boolean {
  let changed = false;
  const tally = options.tally ?? emptyTally(), revive = options.revive;
  /** A row of the other side that a removal here blocks. It gives the time of the row, or null when the row stays out. */
  const blocked = (removed: number, rowChanged: number): number | null => { if (removed <= rowChanged) return rowChanged; tally.removedHere++; return revive === undefined ? null : Math.max(rowChanged + 1, revive); };
  /** Counts a row that both sides have with other contents; `counted` is false for rows of this library that only move to a new key. */
  const settle = (counted: boolean, wins: boolean) => { if (counted) { tally.conflicts++; if (wins) tally.taken++; } return wins; };
  /** `later` for a row that both sides have. */
  const decide = (counted: boolean, rowChanged: number, savedChanged: number, values: () => [unknown, unknown]) => { const wins = later(rowChanged, savedChanged, values), [mine, theirs] = values(); return settle(counted && text(mine) !== text(theirs), wins); };
  const write = (statement: string, ...values: SqlValue[]) => { sql.run(statement, ...values); changed = true; };
  const rowId = () => sql.all<{ id: number }>("SELECT last_insert_rowid() AS id")[0].id;
  const otherSegments = hasTable(other, "segment"), segments = (from: Sql) => from === sql || otherSegments;
  // A snapshot of a version before 2026-12-28 has no memo tables: its notes are only in `note`, and the fold below takes them.
  const otherMemos = hasTable(other, "memo") && hasTable(other, "memo_fold"), memos = (from: Sql) => from === sql || otherMemos;
  /** Joins the note and description rows of one owner: `column` is media or playlist. */
  function mergeMemos(from: Sql, column: "media" | "playlist", fromId: number, id: number, counted: boolean) {
    for (const row of from.all<MemoRow & { role: number }>(`SELECT role, original, edited, changed FROM memo WHERE ${column} = ?`, fromId)) {
      const saved = sql.all<MemoRow>(`SELECT original, edited, changed FROM memo WHERE ${column} = ? AND role = ?`, id, row.role)[0];
      if (saved) {
        const wins = decide(counted, row.changed, saved.changed, () => [[row.original, row.edited], [saved.original, saved.edited]]);
        // The text that loses a conflict stays here as another version (versions.ts).
        if (from === other) settleText(sql, `memo:${column}:${id}:${row.role}`, { text: memoText(saved), changed: saved.changed }, { text: memoText(row), changed: row.changed }, wins);
        if (!wins) continue;
      } else if (from === other) takeBase(sql, `memo:${column}:${id}:${row.role}`, memoText(row));
      if (saved && saved.original === row.original && saved.edited === row.edited && saved.changed === row.changed) continue;
      write(`INSERT INTO memo (${column}, role, original, edited, changed) VALUES (?, ?, ?, ?, ?) ON CONFLICT (${column}, role) DO UPDATE SET original = excluded.original, edited = excluded.edited, changed = excluded.changed`, id, row.role, row.original, row.edited, row.changed);
    }
  }
  const providers = new Map(other.all<ProviderRow>("SELECT * FROM provider").map(row => [row.id, row])), codes = new Map<number, string>();
  function localKey(provider: number, ext: string): Key {
    const row = providers.get(provider)!, key = identityKey(sql, { provider: row.code, template: row.url_template, rules: row.rules, ext });
    codes.set(key.provider, key.code);
    return key;
  }
  const codeOf = ({ provider, ext }: Place) => itemCode(codes.get(provider) ?? sql.all<{ code: string }>("SELECT code FROM provider WHERE id = ?", provider)[0].code, ext);
  const mediaAt = ({ provider, ext }: Place) => sql.all<MediaRow>("SELECT * FROM media WHERE provider = ? AND ext = ?", provider, ext)[0];

  // New keys of recordings come first: all later steps use them.
  const renamed = new Map(sql.all<{ old_provider: number; old_ext: string; new_provider: number; new_ext: string }>("SELECT * FROM renamed").map(row => [placeKey({ provider: row.old_provider, ext: row.old_ext }), { provider: row.new_provider, ext: row.new_ext }]));
  function present(place: Place): Place {
    let next = place;
    for (const seen = new Set<string>(); !seen.has(placeKey(next)); ) { seen.add(placeKey(next)); next = renamed.get(placeKey(next)) ?? next; }
    return next;
  }
  const mediaKey = (provider: number, ext: string) => present(localKey(provider, ext));

  const marks = new Map<string, Mark>();
  function markKey({ provider, ext, what }: Omit<Mark, "at">) {
    if (provider === null || what !== deletedKinds.media && !childKinds.includes(what)) return `${what}\0${provider ?? 0}\0${ext}`;
    const split = what === deletedKinds.media ? ext.length : ext.lastIndexOf("@"), place = present({ provider, ext: ext.slice(0, split) });
    return `${what}\0${place.provider}\0${place.ext}${ext.slice(split)}`;
  }
  const deletedAt = (what: number, provider: number | null, ext: string) => marks.get(`${what}\0${provider ?? 0}\0${ext}`)?.at ?? 0;
  /** A row that came back after its removal has no mark. */
  function forget(what: number, provider: number | null, ext: string) {
    const key = `${what}\0${provider ?? 0}\0${ext}`, mark = marks.get(key);
    if (mark) { sql.run("DELETE FROM deleted WHERE what = ? AND provider IS ? AND ext = ?", mark.what, mark.provider, mark.ext); marks.delete(key); }
  }

  /** Joins the parts of a recording that have their own rows. */
  function mergeParts(from: Sql, fromId: number, id: number, place: Place) {
    // Rows of this library that move to a new key are not a join of the other side.
    const check = (removed: number, rowChanged: number) => from === other ? blocked(removed, rowChanged) : removed > rowChanged ? null : rowChanged;
    const judge = (rowChanged: number, saved: { changed: number }, values: () => [unknown, unknown]) => decide(from === other, rowChanged, saved.changed, values);
    const heard = from.all<{ heat: Uint8Array; sleeps: Uint8Array }>("SELECT heat, sleeps FROM listening WHERE media = ?", fromId)[0];
    if (heard) {
      const saved = sql.all<{ heat: Uint8Array; sleeps: Uint8Array }>("SELECT heat, sleeps FROM listening WHERE media = ?", id)[0], empty = new Uint8Array(), next = [mergeHeat(saved?.heat ?? empty, heard.heat), mergeSleeps(saved?.sleeps ?? empty, heard.sleeps)];
      // The places of this device are in the order of time until another device adds a new one.
      if (!saved || text(next[0]) !== text(saved.heat) || text(next[1]) !== text(mergeSleeps(saved.sleeps, empty))) write("INSERT OR REPLACE INTO listening VALUES (?, ?, ?)", id, next[0], next[1]);
    }
    for (const row of from.all<{ time: number; label: string; added: number; changed: number }>("SELECT * FROM bookmark WHERE media = ? ORDER BY time", fromId)) {
      const mark = `${place.ext}@${row.time}`, saved = sql.all<{ label: string; changed: number }>("SELECT label, changed FROM bookmark WHERE media = ? AND time = ?", id, row.time)[0];
      const time = check(deletedAt(deletedKinds.bookmark, place.provider, mark), row.changed);
      if (time === null) continue;
      if (!saved) write("INSERT INTO bookmark VALUES (?, ?, ?, ?, ?)", id, row.time, row.label, row.added, time);
      else if (judge(time, saved, () => [row.label, saved.label])) write("UPDATE bookmark SET label = ?, added = ?, changed = ? WHERE media = ? AND time = ?", row.label, row.added, time, id, row.time);
      forget(deletedKinds.bookmark, place.provider, mark);
    }
    // A snapshot of an earlier version has no segment table.
    if (segments(from)) for (const row of from.all<{ start: number; stop: number; label: string; added: number; changed: number }>("SELECT start, stop, label, added, changed FROM segment WHERE media = ? ORDER BY added", fromId)) {
      const mark = `${place.ext}@${row.added}`, saved = sql.all<typeof row>("SELECT start, stop, label, added, changed FROM segment WHERE media = ? AND added = ?", id, row.added)[0];
      const time = check(deletedAt(deletedKinds.segment, place.provider, mark), row.changed);
      if (time === null) continue;
      if (!saved) write("INSERT INTO segment (media, start, stop, label, added, changed) VALUES (?, ?, ?, ?, ?, ?)", id, row.start, row.stop, row.label, row.added, time);
      else if (judge(time, saved, () => [[row.start, row.stop, row.label], [saved.start, saved.stop, saved.label]])) write("UPDATE segment SET start = ?, stop = ?, label = ?, changed = ? WHERE media = ? AND added = ?", row.start, row.stop, row.label, time, id, row.added);
      forget(deletedKinds.segment, place.provider, mark);
    }
    for (const row of from.all<{ start: number; title: string; changed: number }>("SELECT * FROM chapter WHERE media = ? ORDER BY start", fromId)) {
      const mark = `${place.ext}@${row.start}`, saved = sql.all<{ title: string; changed: number }>("SELECT title, changed FROM chapter WHERE media = ? AND start = ?", id, row.start)[0];
      const time = check(deletedAt(deletedKinds.chapter, place.provider, mark), row.changed);
      if (time === null) continue;
      if (!saved) write("INSERT INTO chapter VALUES (?, ?, ?, ?)", id, row.start, row.title, time);
      else if (judge(time, saved, () => [row.title, saved.title])) write("UPDATE chapter SET title = ?, changed = ? WHERE media = ? AND start = ?", row.title, time, id, row.start);
      forget(deletedKinds.chapter, place.provider, mark);
    }
    for (const row of from.all<{ time: number | null; text: string; quote: string | null; added: number; changed: number }>("SELECT time, text, quote, added, changed FROM note WHERE media = ? ORDER BY added", fromId)) {
      const mark = `${place.ext}@${row.added}`, saved = sql.all<typeof row>("SELECT time, text, quote, added, changed FROM note WHERE media = ? AND added = ?", id, row.added)[0];
      const time = check(deletedAt(deletedKinds.note, place.provider, mark), row.changed);
      if (time === null) continue;
      if (!saved) write("INSERT INTO note (media, time, text, quote, added, changed) VALUES (?, ?, ?, ?, ?, ?)", id, row.time, row.text, row.quote, row.added, time);
      else if (judge(time, saved, () => [[row.time, row.text, row.quote], [saved.time, saved.text, saved.quote]])) write("UPDATE note SET time = ?, text = ?, quote = ?, changed = ? WHERE media = ? AND added = ?", row.time, row.text, row.quote, time, id, row.added);
      forget(deletedKinds.note, place.provider, mark);
    }
    for (const row of from.all<{ original: string; edited: string | null; changed: number }>("SELECT original, edited, changed FROM description WHERE media = ?", fromId)) {
      const saved = sql.all<typeof row>("SELECT original, edited, changed FROM description WHERE media = ?", id)[0];
      const wins = !saved || judge(row.changed, saved, () => [[row.original, row.edited], [saved.original, saved.edited]]);
      if (saved && from === other) settleText(sql, `description:${id}`, { text: saved.edited ?? saved.original, changed: saved.changed }, { text: row.edited ?? row.original, changed: row.changed }, wins);
      if (!saved && from === other) takeBase(sql, `description:${id}`, row.edited ?? row.original);
      if (wins) write("INSERT OR REPLACE INTO description VALUES (?, ?, ?, ?)", id, row.original, row.edited, row.changed);
    }
    if (memos(from)) {
      mergeMemos(from, "media", fromId, id, from === other);
      for (const row of from.all<{ added: number; changed: number }>("SELECT added, changed FROM memo_fold WHERE media = ?", fromId)) {
        const saved = sql.all<{ changed: number }>("SELECT changed FROM memo_fold WHERE media = ? AND added = ?", id, row.added)[0];
        if (!saved || row.changed > saved.changed) write("INSERT INTO memo_fold VALUES (?, ?, ?) ON CONFLICT (media, added) DO UPDATE SET changed = excluded.changed", id, row.added, row.changed);
      }
    }
    for (const row of from.all<{ ext: string | null; author: string; text: string; posted: number | null; changed: number }>("SELECT ext, author, text, posted, changed FROM comment WHERE media = ? ORDER BY id", fromId)) {
      const saved = sql.all<typeof row & { id: number }>("SELECT * FROM comment WHERE media = ? AND (ext = ? OR text = ?) ORDER BY ext IS ? DESC", id, row.ext, row.text, row.ext)[0];
      if (!saved) write("INSERT INTO comment (media, ext, author, text, posted, changed) VALUES (?, ?, ?, ?, ?, ?)", id, row.ext, row.author, row.text, row.posted, row.changed);
      else if (saved.ext === row.ext && judge(row.changed, saved, () => [[row.author, row.text], [saved.author, saved.text]])) write("UPDATE comment SET author = ?, text = ?, changed = ? WHERE id = ?", row.author, row.text, row.changed, saved.id);
    }
  }

  const languages = (from: Sql) => from.all<{ id: number; code: string }>("SELECT id, code FROM lang");
  const chainName = (from: Sql, chain: number | null) => chain === null ? null : from.all<{ name: string | null }>("SELECT name FROM effect_chain WHERE id = ?", chain)[0]?.name ?? null;
  function writeEffects(chain: number, effects: Effect[]) { sql.run("DELETE FROM effect WHERE chain = ?", chain); for (const item of effects) sql.run("INSERT INTO effect VALUES (?, ?, ?, ?, ?, ?)", chain, item.pos, item.type, item.flags, item.params, item.data); }
  /** The state of a recording without the facts that only one device knows. */
  const mediaValue = (from: Sql, row: MediaRow) => [row.title, row.album, row.author, row.flags, row.pos, chainName(from, row.chain), effectsOf(from, row.chain)];
  /** Joins one recording of `from` into the recording with the given key. */
  function mergeRecording(from: Sql, row: MediaRow, place: Place): number {
    const saved = mediaAt(place), untouched = (item: MediaRow) => (item.flags & mediaFlags.untouched) !== 0;
    const wins = !saved || saved.changed === 0 || (untouched(row) === untouched(saved) ? decide(from === other, row.changed, saved.changed, () => [mediaValue(from, row), mediaValue(sql, saved)]) : settle(from === other, untouched(saved)));
    let id = saved?.id ?? 0;
    if (!saved) { write("INSERT INTO media (provider, ext, title) VALUES (?, ?, ?)", place.provider, place.ext, row.title); id = rowId(); }
    if (wins) {
      const effects = effectsOf(from, row.chain), name = chainName(from, row.chain);
      if (saved) sql.run("DELETE FROM effect_chain WHERE name IS NULL AND id = ?", saved.chain);
      let chain: number | null = null;
      if (name !== null) chain = sql.all<{ id: number }>("SELECT id FROM effect_chain WHERE name = ?", name)[0]?.id ?? null;
      else if (effects.length) { sql.run("INSERT INTO effect_chain (name, changed) VALUES (NULL, ?)", row.changed); chain = rowId(); writeEffects(chain, effects); }
      write("UPDATE media SET title = ?, album = ?, author = ?, flags = ?, pos = ?, chain = ?, changed = ? WHERE id = ?", row.title, row.album, row.author, row.flags, row.pos, chain, row.changed, id);
    }
    const duration = wins ? row.duration || saved?.duration || 0 : saved.duration || row.duration;
    if (duration !== (saved?.duration ?? 0)) write("UPDATE media SET duration = ? WHERE id = ?", duration, id);
    const materials = languages(from).filter(language => Math.floor(row.materials / languageBit(language.id)) % 2).map(language => languageBit(languageId(sql, language.code))).filter(bit => Math.floor((saved?.materials ?? 0) / bit) % 2 === 0);
    if (materials.length) write("UPDATE media SET materials = materials + ? WHERE id = ?", materials.reduce((sum, bit) => sum + bit, 0), id);
    mergeParts(from, row.id, id, place);
    return id;
  }

  for (const row of other.all<{ old_provider: number; old_ext: string; new_provider: number; new_ext: string }>("SELECT * FROM renamed")) {
    const old = localKey(row.old_provider, row.old_ext), next = present(localKey(row.new_provider, row.new_ext)), saved = renamed.get(placeKey(old));
    if (placeKey(old) === placeKey(next) || saved && placeKey(present(old)) === placeKey(next)) continue;
    // Two devices gave one recording different keys: all devices choose the same one.
    if (saved && codeOf(saved) > codeOf(next)) continue;
    renamed.set(placeKey(old), next);
    write("INSERT OR REPLACE INTO renamed VALUES (?, ?, ?, ?)", old.provider, old.ext, next.provider, next.ext);
    const from = mediaAt(old);
    if (!from) continue;
    if (!mediaAt(next)) { write("UPDATE media SET provider = ?, ext = ? WHERE id = ?", next.provider, next.ext, from.id); continue; }
    const id = mergeRecording(sql, from, next);
    for (const table of ["playlist_item", "queue"]) sql.run(`UPDATE ${table} SET media = ? WHERE media = ?`, id, from.id);
    for (const table of ["recent", "media_file", "transfer"]) sql.run(`UPDATE OR IGNORE ${table} SET media = ? WHERE media = ?`, id, from.id);
    sql.run("DELETE FROM effect_chain WHERE name IS NULL AND id = ?", from.chain);
    write("DELETE FROM media WHERE id = ?", from.id);
  }

  for (const mark of sql.all<Mark>("SELECT * FROM deleted")) { const key = markKey(mark); if (mark.at > (marks.get(key)?.at ?? 0)) marks.set(key, mark); }
  /** Date of the row that a mark removes, and its removal. */
  function markedRow({ provider, ext, what }: Omit<Mark, "at">): { date: number; id?: number; remove: () => void } | null {
    if (!knownKinds.has(what)) return null;
    if (what === deletedKinds.media) { const row = mediaAt({ provider: provider!, ext }); return row && row.changed > 0 ? { date: row.changed, id: row.id, remove: () => removeMedia(sql, row.id) } : null; }
    if (childKinds.includes(what)) {
      const split = ext.lastIndexOf("@"), media = mediaAt({ provider: provider!, ext: ext.slice(0, split) }), [table, column] = what === deletedKinds.note ? ["note", "added"] : what === deletedKinds.bookmark ? ["bookmark", "time"] : what === deletedKinds.segment ? ["segment", "added"] : ["chapter", "start"], value = Number(ext.slice(split + 1));
      const row = media && sql.all<{ changed: number }>(`SELECT changed FROM ${table} WHERE media = ? AND ${column} = ?`, media.id, value)[0];
      return row ? { date: row.changed, remove: () => sql.run(`DELETE FROM ${table} WHERE media = ? AND ${column} = ?`, media.id, value) } : null;
    }
    const [table, where, values] = what === deletedKinds.source ? ["source", "provider = ? AND ext = ?", [provider, ext]] as const : what === deletedKinds.chain ? ["effect_chain", "name = ?", [ext]] as const : provider === null ? ["playlist", "provider IS NULL AND title = ?", [ext]] as const : ["playlist", "provider = ? AND ext = ?", [provider, ext]] as const;
    const row = sql.all<{ id: number; changed: number }>(`SELECT id, changed FROM ${table} WHERE ${where} ORDER BY changed DESC`, ...values)[0];
    return row ? { date: row.changed, remove: () => sql.run(`DELETE FROM ${table} WHERE ${where}`, ...values) } : null;
  }
  for (const mark of other.all<Mark>("SELECT * FROM deleted")) {
    const key = markKey({ ...mark, provider: mark.provider === null ? null : localKey(mark.provider, mark.ext).provider, ext: mark.provider === null ? mark.ext : localKey(mark.provider, mark.ext).ext }), [, provider, ...ext] = key.split("\0"), place = { provider: Number(provider) || null, ext: ext.join("\0"), what: mark.what };
    if (mark.at <= (marks.get(key)?.at ?? 0)) continue;
    const row = markedRow(place);
    if (row && (row.date >= mark.at || row.id !== undefined && row.id === keep)) continue;
    if (row) { row.remove(); tally.removedByFile++; }
    forget(place.what, place.provider, place.ext);
    write("INSERT OR REPLACE INTO deleted VALUES (?, ?, ?, ?)", place.provider, place.ext, place.what, mark.at);
    marks.set(key, { ...place, at: mark.at });
  }

  for (const row of other.all<{ id: number; name: string; changed: number }>("SELECT * FROM effect_chain WHERE name IS NOT NULL ORDER BY id")) {
    if (deletedAt(deletedKinds.chain, null, row.name) > row.changed) continue;
    const saved = sql.all<{ id: number; changed: number }>("SELECT id, changed FROM effect_chain WHERE name = ?", row.name)[0], effects = effectsOf(other, row.id);
    if (saved && !later(row.changed, saved.changed, () => [effects, effectsOf(sql, saved.id)])) continue;
    write("INSERT INTO effect_chain (name, changed) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET changed = excluded.changed", row.name, row.changed);
    writeEffects(sql.all<{ id: number }>("SELECT id FROM effect_chain WHERE name = ?", row.name)[0].id, effects);
    forget(deletedKinds.chain, null, row.name);
  }

  const medias = new Map<number, number>();
  for (const row of other.all<MediaRow>("SELECT * FROM media WHERE changed > 0 ORDER BY id")) {
    const place = mediaKey(row.provider, row.ext);
    const time = blocked(deletedAt(deletedKinds.media, place.provider, place.ext), row.changed);
    if (time === null) continue;
    medias.set(row.id, mergeRecording(other, { ...row, changed: time }, place));
    forget(deletedKinds.media, place.provider, place.ext);
  }

  const playlists = new Map<number, number>(), titles = new Map<string, number>();
  for (const row of other.all<PlaylistRow>("SELECT * FROM playlist ORDER BY id")) {
    const key = row.provider === null ? null : localKey(row.provider, row.ext!), name = key?.ext ?? row.title, count = titles.get(row.title) ?? 0;
    // Own playlists have only a title. Two of them with one title are different lists.
    if (!key) titles.set(row.title, count + 1);
    const time = blocked(deletedAt(deletedKinds.playlist, key?.provider ?? null, name), row.changed);
    if (time === null) continue;
    const saved = key ? sql.all<PlaylistRow>("SELECT * FROM playlist WHERE provider = ? AND ext = ?", key.provider, key.ext)[0] : sql.all<PlaylistRow>("SELECT * FROM playlist WHERE provider IS NULL AND title = ? ORDER BY id", row.title)[count];
    const items = other.all<{ media: number }>("SELECT media FROM playlist_item WHERE playlist = ? ORDER BY pos", row.id).flatMap(item => medias.get(item.media) ?? []);
    const codesOf = (list: number[]) => list.map(media => codeOf(sql.all<Place>("SELECT provider, ext FROM media WHERE id = ?", media)[0]));
    let id = saved?.id ?? 0;
    if (!saved) { write("INSERT INTO playlist (provider, ext, title) VALUES (?, ?, ?)", key?.provider ?? null, key?.ext ?? null, row.title); id = rowId(); }
    if (!saved || decide(true, time, saved.changed, () => [[row.title, codesOf(items)], [saved.title, codesOf(sql.all<{ media: number }>("SELECT media FROM playlist_item WHERE playlist = ? ORDER BY pos", id).map(item => item.media))]])) {
      write("UPDATE playlist SET title = ?, changed = ? WHERE id = ?", row.title, time, id);
      sql.run("DELETE FROM playlist_item WHERE playlist = ?", id);
      items.forEach((media, idx) => sql.run("INSERT INTO playlist_item VALUES (?, ?, ?)", id, idx + 1, media));
    }
    playlists.set(row.id, id);
    if (otherMemos) mergeMemos(other, "playlist", row.id, id, true);
    forget(deletedKinds.playlist, key?.provider ?? null, name);
  }
  for (const row of other.all<SourceRow>("SELECT * FROM source ORDER BY id")) {
    const key = localKey(row.provider, row.ext);
    const time = blocked(deletedAt(deletedKinds.source, key.provider, key.ext), row.changed);
    if (time === null) continue;
    const saved = sql.all<SourceRow>("SELECT * FROM source WHERE provider = ? AND ext = ?", key.provider, key.ext)[0], playlist = row.playlist === null ? null : playlists.get(row.playlist) ?? null;
    const value = (item: SourceRow, list: number | null) => [item.kind, item.title, item.flags, item.every, item.quality, list !== null];
    if (!saved || decide(true, time, saved.changed, () => [value(row, playlist), value(saved, saved.playlist)])) write("INSERT INTO source (provider, ext, kind, title, flags, every, quality, playlist, changed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (provider, ext) DO UPDATE SET kind = excluded.kind, title = excluded.title, flags = excluded.flags, every = excluded.every, quality = excluded.quality, playlist = excluded.playlist, changed = excluded.changed", key.provider, key.ext, row.kind, row.title, row.flags, row.every, row.quality, playlist, time);
    forget(deletedKinds.source, key.provider, key.ext);
  }
  // Rows of `note` that came from a device of an earlier version go into the note of their recording.
  if (foldLegacyNotes(sql)) changed = true;
  return changed;
}

/**
 * File names of the library: `live` has the codes that own a cover or subtitles, `renamed` has the old codes with their new ones, and `deleted` has the codes that were removed for ever.
 * A code that is live again is in no other list.
 */
/** The title of the recording or source that owns a file of `covers` or `subs`, for the message about a file that the exchange left out. Null when nothing owns it. */
export function fileOwnerTitle(sql: Sql, folder: "covers" | "subs", name: string): string | null {
  const code = folder === "covers" ? /^(.+)\.(?:jpg|png|webp)$/.exec(name)?.[1] : parseSubtitleFileName(name)?.code;
  if (!code) return null;
  for (const table of ["media", "source"]) for (const row of sql.all<{ code: string; ext: string; title: string }>(`SELECT provider.code, item.ext, item.title FROM ${table} AS item JOIN provider ON provider.id = item.provider WHERE item.ext IS NOT NULL`)) if (codeFileName(itemCode(row.code, row.ext)) === code) return row.title || null;
  return null;
}
export function fileCodes(sql: Sql) {
  const name = (code: string, ext: string) => codeFileName(itemCode(code, ext));
  const live = new Set(["media WHERE item.changed > 0", "source"].flatMap(table => { const [from, where] = table.split(" WHERE "); return sql.all<{ code: string; ext: string }>(`SELECT provider.code, item.ext FROM ${from} AS item JOIN provider ON provider.id = item.provider${where ? ` WHERE ${where}` : ""}`).map(row => name(row.code, row.ext)); }));
  const renamed = new Map(sql.all<{ code: string; ext: string; next: string; next_ext: string }>("SELECT old.code, old_ext AS ext, new.code AS next, new_ext AS next_ext FROM renamed JOIN provider AS old ON old.id = old_provider JOIN provider AS new ON new.id = new_provider").map(row => [name(row.code, row.ext), name(row.next, row.next_ext)] as const).filter(([old]) => !live.has(old)));
  const deleted = new Set(sql.all<{ code: string; ext: string }>("SELECT provider.code, deleted.ext FROM deleted JOIN provider ON provider.id = deleted.provider WHERE what IN (?, ?)", deletedKinds.media, deletedKinds.source).map(row => name(row.code, row.ext)).filter(code => !live.has(code)));
  return { live, renamed, deleted };
}
