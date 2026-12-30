import { Database } from "bun:sqlite";
import { fillSnapshot } from "../src/data/db/exchange.ts";
import { databaseVersion, DatabaseVersionError, openSchema } from "../src/data/db/schema.ts";

export const databaseName = "shravanam.db";
/** Folders of the profile that belong to the library. `cache` can be removed without a loss. */
export const profileFolders = ["covers", "subs", "scripts", "parsers", "downloads", "backups", "cache"];

/**
 * Opens a library database and creates its tables when the file is new.
 * @param {string} path
 * @returns {import("../src/data/db/schema.ts").Sql & { snapshot(): Uint8Array, close(): void }}
 */
export function openLibraryDatabase(path) {
  const database = new Database(path, { create: true, readwrite: true });
  const sql = {
    /** @param {string} text */
    exec(text) { database.exec(text); },
    /** @param {string} text @param {import("../src/data/db/schema.ts").SqlValue[]} values */
    run(text, ...values) { database.query(text).run(...values); },
    /** @template Row @param {string} text @param {import("../src/data/db/schema.ts").SqlValue[]} values @returns {Row[]} */
    all(text, ...values) { return /** @type {Row[]} */ (database.query(text).all(...values)); },
    /** The part of the library that goes to other devices, as the bytes of a database file. It is made in memory, so no plain copy is on the disk. */
    snapshot() {
      database.exec("ATTACH ':memory:' AS snapshot");
      try { fillSnapshot(sql); return database.serialize("snapshot"); }
      finally { database.exec("DETACH snapshot"); }
    },
    close() { database.close(); },
  };
  try { openSchema(sql); } catch (error) { database.close(); throw error; }
  return sql;
}

/** @import { SqlValue } from "../src/data/db/schema.ts" */
/** Opens the snapshot of another device in memory. @param {Uint8Array} bytes @returns {import("../src/data/db/schema.ts").Sql & { close(): void }} */
export function openSnapshot(bytes) {
  const database = Database.deserialize(bytes, { readonly: true });
  const sql = {
    exec(/** @type {string} */ text) { database.exec(text); },
    run(/** @type {string} */ text, /** @type {SqlValue[]} */ ...values) { database.query(text).run(...values); },
    all(/** @type {string} */ text, /** @type {SqlValue[]} */ ...values) { return /** @type {any[]} */ (database.query(text).all(...values)); },
    close() { database.close(); },
  };
  try {
    const version = sql.all("PRAGMA user_version")[0].user_version;
    if (version > databaseVersion) throw new DatabaseVersionError(version);
    if (version !== databaseVersion || sql.all("PRAGMA quick_check(1)")[0].quick_check !== "ok") throw new Error("The snapshot is damaged.");
    return sql;
  } catch (error) { database.close(); throw error; }
}
