import type { OpenDatabase } from "./data/library-file";

let reader: Promise<OpenDatabase> | undefined;
/** SQLite WASM for library files, loaded once on first use. The same module works in the browser, on desktop and in the Android WebView. */
export function libraryFileReader(): Promise<OpenDatabase> {
  reader ??= import("./data/browser-database").then(({ loadBrowserSqlite }) => loadBrowserSqlite()).then(sqlite => (source: Uint8Array | null) => source ? sqlite.openSnapshot(source) : sqlite.open(null));
  reader.catch(() => { reader = undefined; });
  return reader;
}
