import { emptyTally, mergeSnapshot, type JoinTally } from "./exchange";
import { clearLibrary, touchLibrary } from "./records";
import { deletedKinds, hasTable, mediaFlags, type Sql } from "./schema";
import { validSettings, type PlaybackSettings } from "../model";

/** A checked `JoinFileOptions` of a request. */
export function validJoinFileOptions(value: Record<string, unknown>): boolean {
  if (typeof value.revive !== "boolean" || typeof value.check !== "boolean") return false;
  if (value.replace === undefined) return true;
  const replace = value.replace as Record<string, unknown> | null;
  return !!replace && typeof replace === "object" && Object.keys(replace).sort().join() === "everywhere,settings" && typeof replace.everywhere === "boolean" && (replace.settings === null || validSettings(replace.settings)) && value.revive === false;
}

/**
 * What the person chose for a library file: `check` only counts. `revive` takes back rows that this library removed (a join only).
 * `replace` makes the library equal to the file instead of a join: `everywhere` also for the other devices, else the exchange of this device goes on pause. `settings` are the playback settings of the file that replace the current ones, or null.
 */
export type JoinFileOptions = { revive: boolean; check: boolean; replace?: { everywhere: boolean; settings: PlaybackSettings | null } };

/** Rows of the library that the person knows, for the numbers before and after a join. A recording that only a download of this device uses is not counted. */
export type TableCounts = { recordings: number; positions: number; bookmarks: number; segments: number; notes: number; chapters: number; playlists: number; sources: number; listened: number };
export type JoinCounts = { before: TableCounts; after: TableCounts; tally: JoinTally };

export function tableCounts(sql: Sql): TableCounts {
  const count = (query: string, ...values: number[]) => sql.all<{ count: number }>(query, ...values)[0].count;
  const recordings = "SELECT id FROM media WHERE changed > 0";
  return {
    recordings: count("SELECT count(*) AS count FROM media WHERE changed > 0"),
    positions: count("SELECT count(*) AS count FROM media WHERE changed > 0 AND pos > 0"),
    listened: count("SELECT count(*) AS count FROM media WHERE changed > 0 AND flags & ? <> 0", mediaFlags.completed),
    bookmarks: count(`SELECT count(*) AS count FROM bookmark WHERE media IN (${recordings})`),
    // A snapshot of an earlier version has no segment table.
    segments: hasTable(sql, "segment") ? count(`SELECT count(*) AS count FROM segment WHERE media IN (${recordings})`) : 0,
    notes: count(`SELECT count(*) AS count FROM note WHERE media IN (${recordings})`),
    chapters: count(`SELECT count(*) AS count FROM chapter WHERE media IN (${recordings})`),
    playlists: count("SELECT count(*) AS count FROM playlist"),
    sources: count("SELECT count(*) AS count FROM source"),
  };
}

/**
 * Joins a library file that the person opened into the library, with the rules of the exchange (`mergeSnapshot`): the later change wins and a second join changes nothing.
 * The caller owns the transaction: it ends it with ROLLBACK to show the numbers first, and with COMMIT to apply them.
 * `revive` is the present time in seconds when the person chose to take back rows that this library removed.
 */
export function joinFile(sql: Sql, file: Sql, options: { keep?: number; revive?: number } = {}): { changed: boolean; counts: JoinCounts } {
  return joinFiles(sql, [file], options);
}
/** The same for several files one after another, for example the libraries of the other devices before the exchange starts again. */
export function joinFiles(sql: Sql, files: Sql[], options: { keep?: number; revive?: number } = {}): { changed: boolean; counts: JoinCounts } {
  const before = tableCounts(sql), tally = emptyTally();
  let changed = false;
  for (const file of files) changed = mergeSnapshot(sql, file, options.keep, { revive: options.revive, tally }) || changed;
  return { changed, counts: { before, after: tableCounts(sql), tally } };
}

/** The keys of the rows that a removal mark can name: recordings, their bookmarks, notes and chapters, lists and collections. */
function markKeys(sql: Sql) {
  const keys = new Map<string, { provider: number | null; ext: string; what: number }>();
  const add = (provider: number | null, ext: string, what: number) => keys.set(`${what}\0${provider ?? ""}\0${ext}`, { provider, ext, what });
  for (const row of sql.all<{ provider: number; ext: string }>("SELECT provider, ext FROM media WHERE changed > 0")) add(row.provider, row.ext, deletedKinds.media);
  for (const [table, column, what] of [["bookmark", "time", deletedKinds.bookmark], ["segment", "added", deletedKinds.segment], ["note", "added", deletedKinds.note], ["chapter", "start", deletedKinds.chapter]] as const) {
    for (const row of sql.all<{ provider: number; ext: string; part: number }>(`SELECT media.provider, media.ext, ${table}.${column} AS part FROM ${table} JOIN media ON media.id = ${table}.media WHERE media.changed > 0`)) add(row.provider, `${row.ext}@${row.part}`, what);
  }
  for (const row of sql.all<{ provider: number | null; ext: string | null; title: string }>("SELECT provider, ext, title FROM playlist")) add(row.provider, row.provider === null ? row.title : row.ext ?? row.title, deletedKinds.playlist);
  for (const row of sql.all<{ provider: number; ext: string }>("SELECT provider, ext FROM source")) add(row.provider, row.ext, deletedKinds.source);
  return keys;
}

/**
 * Makes the library equal to a library file. The caller owns the transaction, as for `joinFile`.
 * `everywhere`: the rows get a time later than each change of this library, and each row that the file does not have gets a removal mark, so the other devices take the same library at the next exchange.
 * Without it the rows keep the times of the file; the hosts then hold the exchange until the person allows it, because a later change of another device would win again.
 * `now` is the present time in milliseconds. Downloads of this device keep their rows outside the library.
 */
export function replaceWithFile(sql: Sql, file: Sql, options: { everywhere: boolean; now: number; keep?: number }): { changed: boolean; counts: JoinCounts } {
  const before = tableCounts(sql), old = markKeys(sql), tally = emptyTally();
  const latest = sql.all<{ latest: number | null }>("SELECT max(changed) AS latest FROM (SELECT changed FROM media UNION ALL SELECT changed FROM playlist UNION ALL SELECT changed FROM source UNION ALL SELECT changed FROM note UNION ALL SELECT changed FROM bookmark UNION ALL SELECT changed FROM segment UNION ALL SELECT changed FROM chapter UNION ALL SELECT changed FROM comment UNION ALL SELECT changed FROM description)")[0].latest ?? 0;
  clearLibrary(sql);
  // The sleeps of this device are a part of the replaced library too.
  sql.exec("UPDATE listening SET sleeps = x''");
  mergeSnapshot(sql, file, options.keep, { tally });
  sql.run("DELETE FROM media WHERE changed = 0 AND id NOT IN (SELECT media FROM media_file)" + (options.keep === undefined ? "" : " AND id <> ?"), ...(options.keep === undefined ? [] : [options.keep]));
  if (options.everywhere) {
    const at = Math.max(Math.floor(options.now / 1000), latest + 1);
    touchLibrary(sql, at * 1000);
    const present = markKeys(sql);
    for (const [key, mark] of old) if (!present.has(key)) sql.run("INSERT INTO deleted VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET at = max(at, excluded.at)", mark.provider, mark.ext, mark.what, at);
  }
  return { changed: true, counts: { before, after: tableCounts(sql), tally } };
}