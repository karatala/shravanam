import { prepareRuntime, type BackgroundHost } from "./android-background-runtime";
import { AndroidTables, type DeviceFile, type TableFiles, type TableState } from "./data/android-tables";
import { textHash } from "./data/content-identity";
import { byteText } from "./data/db/bytes";
import type { Sql, SqlValue } from "./data/db/schema";
import { DataError, type Library, type PlaybackSettings } from "./data/model";

/** Native work for the tables. `database` 0 is the library, 1 is the opened snapshot of another device. */
export type LibraryHost = {
  primitive: BackgroundHost;
  exec(database: number, sql: string): void;
  run(database: number, sql: string, values: SqlValue[]): void;
  all(database: number, sql: string, values: SqlValue[]): unknown[];
  files: TableFiles;
  encode(data: Uint8Array): string;
  decode(text: string): Uint8Array;
  openSnapshot(idx: number): void;
  closeSnapshot(): void;
};
export type LibraryRequest = { settings: PlaybackSettings } & (
  | { type: "open"; saved: TableState | null; deviceId: string }
  | { type: "convert"; store: string; sleeps: Record<string, number[]>; tapeRates: Record<string, number> }
  | { type: "save"; store: string }
  | { type: "files"; files: DeviceFile[] }
  | { type: "snapshot" }
  | { type: "merge"; devices: string[]; open: string | null; revision?: string }
  | { type: "import"; library: string; prefer: "saved" | "incoming"; check: boolean; revision?: string }
  | { type: "accept"; names: { folder: "covers" | "subs"; name: string }[]; moves: { folder: "covers" | "subs"; name: string; to: string | null }[] }
  | { type: "media" }
);
let tables: AndroidTables | null = null;

/** The library stays in this runtime between the requests, so a save compares only the new state with the last one. */
export function runLibrary(raw: string, host: LibraryHost): string {
  prepareRuntime(host.primitive);
  textHash.digest = text => String(host.primitive("sha256", text));
  byteText.encode = data => host.encode(data); byteText.decode = text => host.decode(text);
  const connection = (database: number): Sql => ({ exec: text => host.exec(database, text), run: (text, ...values) => host.run(database, text, values), all: <Row>(text: string, ...values: SqlValue[]) => host.all(database, text, values) as Row[] });
  const request = JSON.parse(raw) as LibraryRequest, { settings } = request;
  if (request.type === "open" || request.type === "convert") tables = new AndroidTables(connection(0), host.files, text => String(host.primitive("sha256", text)));
  if (!tables) throw new Error("The library is not open");
  switch (request.type) {
    case "open": return JSON.stringify({ store: tables.open(request.saved, request.deviceId, settings) });
    case "convert": return JSON.stringify(tables.convert(request.store, request, settings));
    case "save": return JSON.stringify(tables.save(request.store));
    case "files": tables.saveFiles(request.files); return "{}";
    case "snapshot": tables.snapshot(); return "{}";
    case "merge": return JSON.stringify(tables.merge(request.devices.map((device, idx) => ({ device, open: () => { host.openSnapshot(idx); return connection(1); }, close: () => host.closeSnapshot() })), request.open, settings, request.revision));
    case "import":
      try { return JSON.stringify(tables.importLibrary(JSON.parse(request.library) as Library, request.prefer, settings, request.check, request.revision)); }
      catch (error) { if (error instanceof DataError) return JSON.stringify({ failed: error.code, store: null }); throw error; }
    case "accept": return JSON.stringify(tables.accept(request.names, request.moves, settings));
    case "media": return JSON.stringify({ media: tables.mediaFiles(), codes: tables.codes() });
  }
}
(globalThis as any).shravanamLibrary = runLibrary;
