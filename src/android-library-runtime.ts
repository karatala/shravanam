import { prepareRuntime, type BackgroundHost } from "./android-background-runtime";
import { AndroidTables, type DeviceFile, type TableFiles, type TableState } from "./data/android-tables";
import { textHash } from "./data/content-identity";
import { OpeningFacts } from "./data/opening-facts";
import { byteText } from "./data/db/bytes";
import { DatabaseVersionError, type Sql, type SqlValue } from "./data/db/schema";
import { ANDROID_TIMED_TEXT_BYTES, DataError, type Library, type PlaybackSettings } from "./data/model";

// The phone reads every subtitle track at once, so its library keeps less of them than a computer (model.ts).
AndroidTables.timedTextLimit = ANDROID_TIMED_TEXT_BYTES;

/** Native work for the tables. `database` 0 is the library, 1 is the opened snapshot of another device. */
export type LibraryHost = {
  primitive: BackgroundHost;
  exec(database: number, sql: string): void;
  run(database: number, sql: string, values: SqlValue[]): void;
  all(database: number, sql: string, values: SqlValue[]): unknown[];
  files: TableFiles;
  /** The saved copy of the library before its last replacement. */
  previous(): string;
  encode(data: Uint8Array): string;
  decode(text: string): Uint8Array;
  openSnapshot(idx: number): void;
  closeSnapshot(): void;
};
export type LibraryRequest = { settings: PlaybackSettings } & (
  | { type: "open"; saved: TableState | null; deviceId: string; moved?: string | null; facts?: string | null }
  | { type: "convert"; store: string; sleeps: Record<string, number[]>; tapeRates: Record<string, number> }
  | { type: "save"; store: string }
  | { type: "save-change"; change: string }
  | { type: "files"; files: DeviceFile[] }
  | { type: "snapshot" }
  | { type: "merge"; devices: string[]; open: string | null; revision?: string }
  | { type: "import"; library: string; prefer: "saved" | "incoming"; check: boolean; revision?: string }
  | { type: "join-file"; revive: boolean; check: boolean; replace?: boolean; everywhere?: boolean; open: string | null; revision?: string }
  | { type: "accept"; names: { folder: "covers" | "subs"; name: string }[]; moves: { folder: "covers" | "subs"; name: string; to: string | null }[]; versions?: { id: string; text: string; changed: number }[] }
  | { type: "large-file"; id: string }
  | { type: "media" }
  | { type: "cover"; key: string; url?: string }
  | { type: "title"; key: string; url?: string; queueId?: string }
  | { type: "captions"; key: string }
  | { type: "playable" }
  | { type: "pending" }
);
let tables: AndroidTables | null = null;

/** The records stay in this runtime between the requests, without the contents of covers and subtitles, so a save compares only the new state with the last one. */
export function runLibrary(raw: string, host: LibraryHost): string {
  try { return answer(raw, host); } finally { tables?.rest(); }
}
/** These functions stay in memory for all time, so they must not see the text of a request. */
const connection = (host: LibraryHost, database: number): Sql => ({ exec: text => host.exec(database, text), run: (text, ...values) => host.run(database, text, values), all: <Row>(text: string, ...values: SqlValue[]) => host.all(database, text, values) as Row[] });
function prepareHost(host: LibraryHost) {
  prepareRuntime(host.primitive);
  textHash.digest = text => String(host.primitive("sha256", text));
  byteText.encode = data => host.encode(data); byteText.decode = text => host.decode(text);
}
const newTables = (host: LibraryHost) => new AndroidTables(connection(host, 0), host.files, text => String(host.primitive("sha256", text)), () => String(host.previous()));
function answer(raw: string, host: LibraryHost): string {
  prepareHost(host);
  const request = JSON.parse(raw) as LibraryRequest, { settings } = request;
  if (request.type === "open" || request.type === "convert") tables = newTables(host);
  if (!tables) throw new Error("The library is not open");
  switch (request.type) {
    // `moved` is the library of the one-time move, until its times are restored once (restoreMovedTimes).
    // `facts` of the answer is the new text of the private file for the next opening, or null without a change.
    case "open": { const restored = request.moved ? tables.restoreMovedTimes(request.moved) : null, facts = new OpeningFacts(request.facts, text => textHash.digest(text)), store = tables.open(request.saved, request.deviceId, settings, facts); return JSON.stringify({ store, restored, facts: facts.changed() }); }
    case "convert": return JSON.stringify(tables.convert(request.store, request, settings));
    case "save": return JSON.stringify(tables.save(request.store));
    case "save-change": return JSON.stringify(tables.saveChange(request.change));
    case "files": tables.saveFiles(request.files); return "{}";
    case "snapshot": tables.snapshot(); return "{}";
    case "merge": return JSON.stringify(tables.merge(request.devices.map((device, idx) => ({ device, open: () => { host.openSnapshot(idx); return connection(host, 1); }, close: () => host.closeSnapshot() })), request.open, settings, request.revision));
    case "import":
      try { return JSON.stringify(tables.importLibrary(JSON.parse(request.library) as Library, request.prefer, settings, request.check, request.revision)); }
      catch (error) { if (error instanceof DataError) return JSON.stringify({ failed: error.code, store: null }); throw error; }
    case "join-file":
      try { return JSON.stringify(tables.joinLibraryFile({ device: "file", open: () => { host.openSnapshot(0); return connection(host, 1); }, close: () => host.closeSnapshot() }, { revive: request.revive, check: request.check, ...(request.replace ? { replace: { everywhere: request.everywhere === true, settings: null } } : {}) }, request.open, settings, request.revision)); }
      catch (error) { if (error instanceof DataError || error instanceof DatabaseVersionError) return JSON.stringify({ failed: error instanceof DataError ? error.code : "version", store: null }); throw error; }
    case "accept": return JSON.stringify(tables.accept(request.names, request.moves, settings, request.versions ?? []));
    // A file of the folder above the limit of one file: the message names its recording (exchange-limits.ts).
    case "large-file": return JSON.stringify({ message: tables.largeFileProblem(request.id) });
    case "media": return JSON.stringify({ media: tables.mediaFiles(), codes: tables.codes() });
    case "cover": return JSON.stringify({ cover: tables.cover(request.key, request.url) });
    case "title": return JSON.stringify({ shown: tables.shownTitle(request.key, request.url, request.queueId) });
    case "captions": return JSON.stringify(tables.captions(request.key));
    case "playable": return JSON.stringify({ media: tables.playable() });
    case "pending": return JSON.stringify({ pending: tables.pending() });
  }
}
(globalThis as any).shravanamLibrary = runLibrary;
