import { registerPlugin } from "@capacitor/core";
import type { FileIdentity, PlaybackSettings, Values } from "./data/model";
import type { SleepTimelineMarker } from "./sleep";
import type { JoinCounts } from "./data/db/join-file";
import { recordTiming, timed, timedMethods } from "./timing-log";

export type NativeFile = { id: string; name: string; kind: "audio" | "video"; url?: string; file?: FileIdentity; position: number; duration: number; completed: boolean };
export type ListeningSpan = { id: string; file: NativeFile; value: Values["history"] };
export type PlaybackFacts = { revision?: string; currentId: string | null; files: NativeFile[]; history: ListeningSpan[]; settings: PlaybackSettings; bookmarks?: { file: NativeFile; marker: SleepTimelineMarker }[] };
type Document = { version: number; data: string | null; same?: boolean };
interface DataBridge {
  pickRelink(): Promise<{cancelled?:boolean; token:string; key:string; kind:"audio"|"video"; file:FileIdentity}>;
  acceptRelink(options:{token:string}): Promise<{saved:boolean}>;
  /** `known`: the version that this window already has. The phone then answers `same` without the text. An older application ignores it and gives the text. */
  read(options: { name: string; known?: number }): Promise<Document>;
  /** `change`: the small difference to the state of `version`, so the tables do not read the complete text. `previous`: the new recovery copy, when it changed. An older application ignores both. `savedMs`: the time of the native save. */
  write(options: { name: string; version: number; data: string; change?: string; previous?: string }): Promise<{ version: number; savedMs?: number }>;
  /** Adds the records of an archive to the tables. `check` only counts them. */
  importLibrary(options: { library: string; prefer: "saved" | "incoming"; check: boolean; revision?: string }): Promise<{ added: number; conflicts: number; duplicates: number; failed?: string }>;
  /** Joins a library file that the page converted to a database (base64). `check` only counts. */
  joinLibraryFile(options: { file: string; revive: boolean; check: boolean; replace?: boolean; everywhere?: boolean; revision?: string }): Promise<{ changed: boolean; counts: JoinCounts; failed?: string }>;
  /** The snapshot of the current library in base64, without local paths. */
  copyLibrary(): Promise<{ copy: string }>;
  saveCopy(options: { copy: string; filename: string }): Promise<{ saved: boolean }>;
  saveArchive(options: { archive: string; filename: string }): Promise<{ saved: boolean }>;
  saveDocument(options: { text: string; filename: string; mime: "application/json" | "text/markdown" | "text/vtt" | "application/x-subrip" }): Promise<{ saved: boolean }>;
  sha256(options: { text: string }): Promise<{ hash: string }>;
}
const plugin = registerPlugin<DataBridge>("ShravanamLibrary");
export const androidData = timedMethods("android", plugin);
export const readAndroidData = (name: string, known?: number) => timed(`android.read.${name}`, () => plugin.read({ name, ...(known === undefined ? {} : { known }) }));
export const writeAndroidData = async (name: string, version: number, data: string, part: { change?: string; previous?: string } = {}) => {
  const saved = await timed(`android.write.${name}`, () => plugin.write({ name, version, data, ...part }));
  if (saved.savedMs !== undefined) recordTiming(`native.save.${name}`, saved.savedMs);
  return saved.version;
};
