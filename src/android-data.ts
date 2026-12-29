import { registerPlugin } from "@capacitor/core";
import type { FileIdentity, PlaybackSettings, Values } from "./data/model";
import type { SleepTimelineMarker } from "./sleep";
import type { JoinCounts } from "./data/db/join-file";
import { recordTiming, timed } from "./timing-log";

export type NativeFile = { id: string; name: string; kind: "audio" | "video"; url?: string; file?: FileIdentity; position: number; duration: number; completed: boolean };
export type ListeningSpan = { id: string; file: NativeFile; value: Values["history"] };
export type PlaybackFacts = { revision?: string; currentId: string | null; files: NativeFile[]; history: ListeningSpan[]; settings: PlaybackSettings; bookmarks?: { file: NativeFile; marker: SleepTimelineMarker }[] };
type Document = { version: number; data: string | null };
interface DataBridge {
  pickRelink(): Promise<{cancelled?:boolean; token:string; key:string; kind:"audio"|"video"; file:FileIdentity}>;
  acceptRelink(options:{token:string}): Promise<{saved:boolean}>;
  read(options: { name: string }): Promise<Document>;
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
export const androidData = registerPlugin<DataBridge>("ShravanamLibrary");
export const readAndroidData = (name: string) => timed(`bridge.${name}.read`, () => androidData.read({ name }));
export const writeAndroidData = async (name: string, version: number, data: string, part: { change?: string; previous?: string } = {}) => {
  const saved = await timed(`bridge.${name}.write`, () => androidData.write({ name, version, data, ...part }));
  if (saved.savedMs !== undefined) recordTiming(`native.${name}.save`, saved.savedMs);
  return saved.version;
};
