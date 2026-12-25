import { registerPlugin } from "@capacitor/core";
import type { DavTransport } from "./data/webdav";
import type { FileIdentity, PlaybackSettings, Values } from "./data/model";
import type { SleepTimelineMarker } from "./sleep";

export type NativeFile = { id: string; name: string; kind: "audio" | "video"; url?: string; file?: FileIdentity; position: number; duration: number; completed: boolean };
export type ListeningSpan = { id: string; file: NativeFile; value: Values["history"] };
export type PlaybackFacts = { revision?: string; currentId: string | null; files: NativeFile[]; history: ListeningSpan[]; settings: PlaybackSettings; bookmarks?: { file: NativeFile; marker: SleepTimelineMarker }[] };
type Document = { version: number; data: string | null };
interface DataBridge {
  pickRelink(): Promise<{cancelled?:boolean; token:string; key:string; kind:"audio"|"video"; file:FileIdentity}>;
  acceptRelink(options:{token:string}): Promise<{saved:boolean}>;
  read(options: { name: string }): Promise<Document>;
  write(options: { name: string; version: number; data: string }): Promise<{ version: number }>;
  /** Adds the records of an archive to the tables. `check` only counts them. */
  importLibrary(options: { library: string; prefer: "saved" | "incoming"; check: boolean; revision?: string }): Promise<{ added: number; conflicts: number; duplicates: number; failed?: string }>;
  saveArchive(options: { archive: string; filename: string }): Promise<{ saved: boolean }>;
  saveDocument(options: { text: string; filename: string; mime: "application/json" | "text/markdown" | "text/vtt" | "application/x-subrip" }): Promise<{ saved: boolean }>;
  sha256(options: { text: string }): Promise<{ hash: string }>;
  dav(options: { url: string; method: string; headers: Record<string,string>; body: string }): Promise<{status:number; body:string; etag?:string}>;
}
export const androidData = registerPlugin<DataBridge>("ShravanamLibrary");
export const readAndroidData = (name: string) => androidData.read({ name });
export const writeAndroidData = async (name: string, version: number, data: string) => (await androidData.write({ name, version, data })).version;

export const androidDav: DavTransport = async (url, options) => {
  const result = await androidData.dav({ url: url.href, method: options.method ?? "GET", headers: Object.fromEntries(new Headers(options.headers)), body: typeof options.body === "string" ? options.body : "" });
  return new Response([204,205,304].includes(result.status) ? null : result.body, { status: result.status, headers: result.etag ? { etag: result.etag } : {} });
};
