import type { Sqlite3Static } from "@sqlite.org/sqlite-wasm";
import wasmFile from "@sqlite.org/sqlite-wasm/sqlite3.wasm" with { type: "file" };
import { fillSnapshot } from "./db/exchange";
import { openSchema, type Sql, type SqlValue } from "./db/schema";

export type BrowserDatabase = Sql & { /** The complete database file. */ bytes(): Uint8Array; /** The part of the library that goes to other devices. */ snapshot(): Uint8Array; close(): void };
export type BrowserSqlite = { /** Opens a library database in memory. Null gives a new one with empty tables. */ open(bytes: Uint8Array | null): BrowserDatabase; /** Opens the snapshot of another device. The caller checks its version. */ openSnapshot(bytes: Uint8Array): Sql & { close(): void } };

const wasmBytes = async () => { const response = await fetch(new URL(wasmFile, document.baseURI)); if (!response.ok) throw new Error(`Cannot load the database module: ${response.status}`); return response.arrayBuffer(); };

/**
 * SQLite for the browser. The database is in memory, and browser-store.ts keeps its bytes in IndexedDB.
 * The OPFS modes of SQLite are not used: one of them needs special server headers, and the other one works in one tab only.
 */
export async function loadBrowserSqlite(read: () => Promise<ArrayBuffer | Uint8Array> = wasmBytes): Promise<BrowserSqlite> {
  const [{ default: start }, module] = await Promise.all([import("@sqlite.org/sqlite-wasm"), read().then(bytes => WebAssembly.compile(bytes as BufferSource))]);
  // The wrapper looks for its file beside its own script, but the build gives this file another name. So the module is given here.
  const instantiateWasm = (imports: WebAssembly.Imports, receive: (instance: WebAssembly.Instance) => void) => { void WebAssembly.instantiate(module, imports).then(receive); return {}; };
  const { capi, wasm, oo1 } = await (start as (options: object) => Promise<Sqlite3Static>)({ instantiateWasm, print: () => {}, printErr: (text: string) => console.warn(text) });
  function connect(bytes: Uint8Array | null) {
    const database = new oo1.DB(":memory:");
    if (bytes) {
      const memory = wasm.allocFromTypedArray(bytes), code = capi.sqlite3_deserialize(database.pointer!, "main", memory, bytes.length, bytes.length, capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_RESIZEABLE);
      if (code) { database.close(); throw new Error(`Cannot open the database: ${code}`); }
    }
    const bound = (values: SqlValue[]) => values.length ? { bind: values } : {};
    const sql: Sql & { close(): void } = {
      exec(text) { database.exec(text); },
      run(text, ...values) { database.exec({ sql: text, ...bound(values) }); },
      all: <Row>(text: string, ...values: SqlValue[]) => database.exec({ sql: text, ...bound(values), rowMode: "object", returnValue: "resultRows" }) as Row[],
      close() { database.close(); },
    };
    return { sql, file: (schema: string) => capi.sqlite3_js_db_export(database.pointer!, schema) };
  }
  return {
    open(bytes) {
      const { sql, file } = connect(bytes);
      try { openSchema(sql); } catch (error) { sql.close(); throw error; }
      return {
        ...sql,
        bytes: () => file("main"),
        snapshot() {
          sql.exec("ATTACH ':memory:' AS snapshot");
          try { fillSnapshot(sql); return file("snapshot"); }
          finally { sql.exec("DETACH snapshot"); }
        },
      };
    },
    openSnapshot: bytes => connect(bytes).sql,
  };
}
