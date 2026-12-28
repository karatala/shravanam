/** Tables of shravanam.db. STORAGE_PLAN.md section 3 owns the meaning of each table and column. */
import { foldLegacyNotes } from "./memo";
import { textBaseTable, textVersionTable } from "./versions";
export type SqlValue = string | number | null | Uint8Array;
/** The small part of an SQLite connection that the shared code needs. Each platform supplies its own adapter. */
export type Sql = { exec(sql: string): void; run(sql: string, ...values: SqlValue[]): void; all<Row>(sql: string, ...values: SqlValue[]): Row[] };

export const databaseVersion = 1;

export const providerIds = { file: 1, yt: 2, ytpl: 3, ytch: 4, web: 5 } as const;
/** `web` keeps an address that no site rule describes: its ext is the complete address. */
export const builtinProviders: { id: number; code: string; template: string | null }[] = [
  { id: providerIds.file, code: "file", template: null },
  { id: providerIds.yt, code: "yt", template: "https://youtube.com/watch?v={ext}" },
  { id: providerIds.ytpl, code: "ytpl", template: "https://youtube.com/playlist?list={ext}" },
  { id: providerIds.ytch, code: "ytch", template: "https://youtube.com/channel/{ext}" },
  { id: providerIds.web, code: "web", template: "{ext}" },
];
export const builtinLanguages = [{ id: 1, code: "ru" }, { id: 2, code: "en" }];

// Flags: the values are added together. 2 always means video.
/** `untouched`: the recording came from a list or a link and the person has not listened to it or changed it yet. Such a row never replaces the work of another device. */
export const mediaFlags = { completed: 1, video: 2, trashed: 4, untouched: 8 } as const;
export const sourceFlags = { autoDownload: 1, video: 2, subscribed: 4 } as const;
/** `explicit`: the person chose this link, so its download may ask yt-dlp as the last attempt. */
export const mediaFileFlags = { explicit: 1, video: 2, trashed: 4 } as const;
export const effectFlags = { enabled: 1 } as const;
// Numbers: a column holds exactly one of the values.
export const providerRules = { builtin: 0, user: 1 } as const;
export const sourceKinds = { page: 0, playlist: 1, channel: 2 } as const;
export const subtitleOrigins = { source: 0, auto: 1, whisper: 2, import: 3 } as const;
/** `running`: started and not finished. After a restart the person continues it. `paused`: the person stopped it to continue later. */
export const fileStatus = { waiting: 0, ready: 1, running: 2, error: 3, paused: 4 } as const;
export const transferKinds = { download: 0, copy: 1 } as const;
export const mediaFileKinds = { own: 0, downloaded: 1, cache: 2 } as const;
export const effectTypes = { tape: 1, equalizer: 2, compressor: 3, limiter: 4, denoise: 5 } as const;
/** `segment` (2026-12-26): versions before it send a mark of 7 to their playlist branch, where its key (`<ext>@<added>`) names no playlist, so it removes nothing there. */
export const deletedKinds = { media: 0, source: 1, playlist: 2, note: 3, bookmark: 4, chain: 5, chapter: 6, segment: 7 } as const;

/** Tables that travel to other devices, parents before children. */
export const syncedTables = ["provider", "lang", "effect_chain", "effect", "media", "listening", "playlist", "playlist_item", "source", "bookmark", "segment", "note", "description", "comment", "chapter", "memo", "memo_fold", "deleted", "renamed"] as const;
/** Saved A-B loops: start and stop in tenths of a second. `added` is the key, so a moved point changes the same row. Added to format 1 without a new number: earlier versions do not read it, and their snapshots do not have it. */
const segmentTable = "CREATE TABLE IF NOT EXISTS segment (media INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE, start INTEGER NOT NULL, stop INTEGER NOT NULL, label TEXT NOT NULL DEFAULT '', added INTEGER NOT NULL, changed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (media, added)) WITHOUT ROWID;";
/** The note of a recording or playlist and the description of a playlist, and the rows of `note` that are in a note now (memo.ts, 2026-12-28). Added to format 1 without a new number, as `segment`. */
export const memoTable = "CREATE TABLE IF NOT EXISTS memo (media INTEGER REFERENCES media(id) ON DELETE CASCADE, playlist INTEGER REFERENCES playlist(id) ON DELETE CASCADE, role INTEGER NOT NULL, original TEXT NOT NULL DEFAULT '', edited TEXT, changed INTEGER NOT NULL DEFAULT 0, CHECK ((media IS NULL) <> (playlist IS NULL)), UNIQUE (media, role), UNIQUE (playlist, role));";
export const memoFoldTable = "CREATE TABLE IF NOT EXISTS memo_fold (media INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE, added INTEGER NOT NULL, changed INTEGER NOT NULL, PRIMARY KEY (media, added)) WITHOUT ROWID;";
/** True when a database, for example a snapshot of an earlier version, has the table. */
export const hasTable = (sql: Sql, name: string) => sql.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", name).length > 0;
/** Tables of this device only. */
export const localTables = ["recent", "queue", "media_file", "transfer", "sub_check", "subs_search", "text_version", "text_base"] as const;

const tables = `
CREATE TABLE provider (id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, url_template TEXT, rules INTEGER NOT NULL DEFAULT 0);
CREATE TABLE lang (id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE);
CREATE TABLE effect_chain (id INTEGER PRIMARY KEY, name TEXT UNIQUE, changed INTEGER NOT NULL DEFAULT 0);
CREATE TABLE effect (chain INTEGER NOT NULL REFERENCES effect_chain(id) ON DELETE CASCADE, pos INTEGER NOT NULL, type INTEGER NOT NULL, flags INTEGER NOT NULL DEFAULT 0, params TEXT NOT NULL DEFAULT '', data BLOB, PRIMARY KEY (chain, pos)) WITHOUT ROWID;
CREATE TABLE media (id INTEGER PRIMARY KEY, provider INTEGER NOT NULL REFERENCES provider(id), ext TEXT NOT NULL, title TEXT NOT NULL, album TEXT, author TEXT, duration INTEGER NOT NULL DEFAULT 0, flags INTEGER NOT NULL DEFAULT 0, chain INTEGER REFERENCES effect_chain(id) ON DELETE SET NULL, pos INTEGER NOT NULL DEFAULT 0, materials INTEGER NOT NULL DEFAULT 0, changed INTEGER NOT NULL DEFAULT 0, UNIQUE (provider, ext));
CREATE INDEX media_chain ON media(chain);
CREATE TABLE listening (media INTEGER PRIMARY KEY REFERENCES media(id) ON DELETE CASCADE, heat BLOB NOT NULL, sleeps BLOB NOT NULL);
CREATE TABLE playlist (id INTEGER PRIMARY KEY, provider INTEGER REFERENCES provider(id), ext TEXT, title TEXT NOT NULL, changed INTEGER NOT NULL DEFAULT 0, UNIQUE (provider, ext));
CREATE TABLE playlist_item (playlist INTEGER NOT NULL REFERENCES playlist(id) ON DELETE CASCADE, pos INTEGER NOT NULL, media INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE, PRIMARY KEY (playlist, pos)) WITHOUT ROWID;
CREATE INDEX playlist_item_media ON playlist_item(media);
CREATE TABLE source (id INTEGER PRIMARY KEY, provider INTEGER NOT NULL REFERENCES provider(id), ext TEXT NOT NULL, kind INTEGER NOT NULL DEFAULT 0, title TEXT NOT NULL, flags INTEGER NOT NULL DEFAULT 0, every INTEGER NOT NULL DEFAULT 24, quality INTEGER NOT NULL DEFAULT 720, playlist INTEGER REFERENCES playlist(id) ON DELETE SET NULL, changed INTEGER NOT NULL DEFAULT 0, UNIQUE (provider, ext));
CREATE INDEX source_playlist ON source(playlist);
CREATE TABLE bookmark (media INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE, time INTEGER NOT NULL, label TEXT NOT NULL DEFAULT '', added INTEGER NOT NULL, changed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (media, time)) WITHOUT ROWID;
CREATE TABLE note (id INTEGER PRIMARY KEY, media INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE, time INTEGER, text TEXT NOT NULL, quote TEXT, added INTEGER NOT NULL, changed INTEGER NOT NULL DEFAULT 0, UNIQUE (media, added));
CREATE TABLE description (media INTEGER PRIMARY KEY REFERENCES media(id) ON DELETE CASCADE, original TEXT NOT NULL, edited TEXT, changed INTEGER NOT NULL DEFAULT 0);
CREATE TABLE comment (id INTEGER PRIMARY KEY, media INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE, ext TEXT, author TEXT NOT NULL DEFAULT '', text TEXT NOT NULL, posted INTEGER, changed INTEGER NOT NULL DEFAULT 0, UNIQUE (media, ext));
CREATE TABLE chapter (media INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE, start INTEGER NOT NULL, title TEXT NOT NULL, changed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (media, start)) WITHOUT ROWID;
CREATE TABLE deleted (provider INTEGER REFERENCES provider(id), ext TEXT NOT NULL, what INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE UNIQUE INDEX deleted_key ON deleted(what, ifnull(provider, 0), ext);
CREATE TABLE renamed (old_provider INTEGER NOT NULL REFERENCES provider(id), old_ext TEXT NOT NULL, new_provider INTEGER NOT NULL REFERENCES provider(id), new_ext TEXT NOT NULL, PRIMARY KEY (old_provider, old_ext)) WITHOUT ROWID;
CREATE TABLE recent (media INTEGER PRIMARY KEY REFERENCES media(id) ON DELETE CASCADE, opened INTEGER NOT NULL);
CREATE TABLE queue (pos INTEGER PRIMARY KEY, media INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE);
CREATE INDEX queue_media ON queue(media);
CREATE TABLE media_file (media INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE, kind INTEGER NOT NULL DEFAULT 0, flags INTEGER NOT NULL DEFAULT 0, quality INTEGER, status INTEGER NOT NULL DEFAULT 0, path TEXT NOT NULL, size INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0, error TEXT, PRIMARY KEY (media, path)) WITHOUT ROWID;
CREATE TABLE transfer (kind INTEGER NOT NULL DEFAULT 0, media INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE, status INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (kind, media)) WITHOUT ROWID;
CREATE INDEX transfer_media ON transfer(media);
CREATE TABLE sub_check (source INTEGER PRIMARY KEY REFERENCES source(id) ON DELETE CASCADE, at INTEGER NOT NULL);
CREATE VIRTUAL TABLE subs_search USING fts5(text, media UNINDEXED, file UNINDEXED, start UNINDEXED);
`;

/** Runs a task in one transaction. After an error the database is as it was before. */
export function transaction<Result>(sql: Sql, task: () => Result): Result {
  sql.exec("BEGIN IMMEDIATE");
  try { const result = task(); sql.exec("COMMIT"); return result; }
  catch (error) { sql.exec("ROLLBACK"); throw error; }
}

export class DatabaseVersionError extends Error {
  constructor(public found: number) {
    super(`The library file shravanam.db has format ${found}, but this version of Shravanam reads format ${databaseVersion}. Install the newest Shravanam and open the library again. / Файл библиотеки shravanam.db имеет формат ${found}, а эта версия Shravanam читает формат ${databaseVersion}. Установите последнюю версию Shravanam и откройте библиотеку снова.`);
    Object.setPrototypeOf(this, DatabaseVersionError.prototype);
  }
}

/** Creates the tables in an empty database. A database of another format is refused and stays unchanged. */
export function openSchema(sql: Sql) {
  sql.exec("PRAGMA foreign_keys = ON");
  const found = sql.all<{ user_version: number }>("PRAGMA user_version")[0].user_version;
  if (found === databaseVersion) {
    // The first databases of format 1 have no error column. It is a table of this device only, so the format number and the exchange stay the same.
    if (!sql.all<{ name: string }>("PRAGMA table_info(media_file)").some(column => column.name === "error")) sql.exec("ALTER TABLE media_file ADD COLUMN error TEXT");
    // One statement in the call: the Android engine runs only the first statement of a line.
    if (!hasTable(sql, "segment")) sql.exec(segmentTable);
    if (!hasTable(sql, "memo")) sql.exec(memoTable);
    if (!hasTable(sql, "memo_fold")) sql.exec(memoFoldTable);
    if (!hasTable(sql, "text_version")) sql.exec(textVersionTable);
    if (!hasTable(sql, "text_base")) sql.exec(textBaseTable);
    // Notes of the earlier form, also those that an exchange brought, go into the one note of their recording.
    if (sql.all<{ count: number }>("SELECT count(*) AS count FROM note LEFT JOIN memo_fold ON memo_fold.media = note.media AND memo_fold.added = note.added WHERE memo_fold.changed IS NULL OR note.changed > memo_fold.changed")[0].count) transaction(sql, () => foldLegacyNotes(sql));
    return;
  }
  if (found !== 0) throw new DatabaseVersionError(found);
  transaction(sql, () => {
    sql.exec(tables);
    sql.exec(segmentTable);
    sql.exec(memoTable);
    sql.exec(memoFoldTable);
    sql.exec(textVersionTable);
    sql.exec(textBaseTable);
    for (const provider of builtinProviders) sql.run("INSERT INTO provider (id, code, url_template, rules) VALUES (?, ?, ?, ?)", provider.id, provider.code, provider.template, providerRules.builtin);
    for (const language of builtinLanguages) sql.run("INSERT INTO lang (id, code) VALUES (?, ?)", language.id, language.code);
    sql.exec(`PRAGMA user_version = ${databaseVersion}`);
  });
}
