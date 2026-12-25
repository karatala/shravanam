import { Database } from "bun:sqlite";
import { openSchema } from "../src/data/db/schema.ts";

export const databaseName = "shravanam.db";
/** Folders of the profile that belong to the library. `cache` can be removed without a loss. */
export const profileFolders = ["covers", "subs", "scripts", "parsers", "downloads", "backups", "cache"];

/**
 * Opens a library database and creates its tables when the file is new.
 * @param {string} path
 * @returns {import("../src/data/db/schema.ts").Sql & { close(): void }}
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
    close() { database.close(); },
  };
  try { openSchema(sql); } catch (error) { database.close(); throw error; }
  return sql;
}
