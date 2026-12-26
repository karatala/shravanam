import type { BrowserSqlite } from "./data/browser-database";
import type { OpenDatabase, SnapshotDatabase } from "./data/library-file";

let sqlite: Promise<BrowserSqlite> | undefined;
/** SQLite WASM for library files, loaded once on first use. The same module works in the browser, on desktop and in the Android WebView. */
function load() {
  sqlite ??= import("./data/browser-database").then(({ loadBrowserSqlite }) => loadBrowserSqlite());
  sqlite.catch(() => { sqlite = undefined; });
  return sqlite;
}
export async function libraryFileReader(): Promise<OpenDatabase> {
  const engine = await load();
  return (source: Uint8Array | null) => source ? engine.openSnapshot(source) : engine.open(null);
}
/** A new empty database whose snapshot is the form of a library file for a join. */
export async function snapshotDatabase(): Promise<SnapshotDatabase> {
  const engine = await load();
  return () => engine.open(null);
}