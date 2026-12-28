import type { Config, ConfigChanges } from "./data/db/config";
import type { FileVersion } from "./data/db/versions";
import type { DeviceSecretStore } from "./device-secret";
import type { WebDavConnection } from "./webdav-folder";

/** What a platform gives to the common exchange with the library folder (exchange-engine.ts) and to the media copies (media-copies.ts). */

/** `fact` changes when the file changes. `time` is in milliseconds. */
export type FileFact = { fact: string; size: number; time: number };
/** A new file that gets its final name only when it is complete. */
export interface PendingFile { write(bytes: Uint8Array): Promise<void>; finish(): Promise<void>; drop(): Promise<void> }
/** The folder that the person chose. Paths have the form `sync/home-pc.db`. A missing file is null and never an error. */
export interface ExchangeFolder {
  /** Another value is another folder. */
  id: string;
  list(directory: string): Promise<Map<string, FileFact>>;
  stat(path: string): Promise<FileFact | null>;
  read(path: string): Promise<Uint8Array | null>;
  /** Replaces the file as a whole and creates its directory. The file gets `time` where the folder allows this. */
  write(path: string, data: Uint8Array | string, time?: number): Promise<FileFact>;
  /** Gives a complete file another name in the same directory and replaces the file that has it. */
  move(from: string, to: string): Promise<FileFact>;
  remove(path: string): Promise<void>;
  stream(path: string): Promise<ReadableStream<Uint8Array>>;
  /** `device` keeps the pending files of two devices apart. `size` is the exact size of the complete file. */
  create(path: string, device: string, size: number): Promise<PendingFile>;
}

export type LibraryFolder = "covers" | "subs";
export type IncomingFile = { folder: LibraryFolder; name: string; data: Uint8Array | string; time: number };
/** Changes of the library during one step of the exchange. All methods must be called before the first `await` of the step. */
export interface JoinedLibrary {
  /** `openId`: this recording is open in the player, so its removal waits. `version`: a newer application made this snapshot. */
  mergeSnapshots(snapshots: { device: string; bytes: Uint8Array }[], openId?: string): { changed: boolean; failed: { device: string; version: boolean }[] };
  /** The present fact of a file, for example `covers/yt-1.jpg`. */
  fact(id: string): string | null;
  /** Gives a file another name. Null removes it. A file that has the new name already stays. */
  move(folder: LibraryFolder, name: string, to: string | null): void;
  /** Saves files with their times and gives the paths of the saved ones. A file that would break the library is left out. */
  acceptFiles(files: IncomingFile[]): string[];
  /** Keeps subtitle files that lost a conflict on this device as other versions (data/db/versions.ts). */
  keepVersions(items: FileVersion[]): void;
  saveShared(shared: Config["Shared"]): void | Promise<void>;
}

export interface MediaItem { /** The name of its copy without the extension. */ code: string; title: string; mediaId: string | null; /** The name and size of a recording that is only a file. */ original: { name: string; size: number } | null }
export interface LocalMedia { extension: string; size: number; stream(): ReadableStream<Uint8Array>; unchanged(): Promise<boolean> }
export interface MediaDevice {
  /** `renamed`: old codes with the present ones. */
  recordings(): Promise<{ items: MediaItem[]; renamed: Map<string, string> }>;
  /** The first complete file of the recording on this device. */
  find(item: MediaItem): Promise<LocalMedia | null>;
  /** True when this copy is here already. */
  has(code: string, name: string, size: number): Promise<boolean>;
  create(code: string, name: string): Promise<PendingFile>;
  /** Connects the saved copy with its recording. */
  attach(mediaId: string, code: string, name: string): Promise<unknown>;
}

export interface ExchangeDevice {
  usualName(): string;
  config(): Config | Promise<Config>;
  saveConfig(changes: ConfigChanges): Promise<void>;
  /** Null: the folder of config.ini is not available now. */
  openFolder(): Promise<ExchangeFolder | null>;
  /** Private files of this device. They never go to the folder. */
  readState(name: string): Promise<Uint8Array | null>;
  writeState(name: string, data: Uint8Array | string): Promise<void>;
  /** Saves the last position and settings before an exchange. */
  saveLibrary(): Promise<void>;
  snapshot(): Uint8Array | Promise<Uint8Array>;
  fileCodes(): FileCodes | Promise<FileCodes>;
  files(folder: LibraryFolder): Promise<Map<string, FileFact>>;
  file(id: string): Promise<Uint8Array>;
  /** Null: a recording plays, so the change must wait. */
  join<Result extends { changed: boolean }>(action: (library: JoinedLibrary, openId?: string) => Result | Promise<Result>): Promise<Result | null>;
  media: MediaDevice;
  secrets: DeviceSecretStore;
  /** The library folder on a WebDAV server. A browser page has none: servers refuse requests from another site. */
  webdav?: WebDavConnection;
  /** Several windows can work with one library. Only one of them exchanges at a time. */
  exclusive?<Result>(task: () => Promise<Result>): Promise<Result>;
}
export type FileCodes = { live: ReadonlySet<string>; renamed: ReadonlyMap<string, string>; deleted: ReadonlySet<string> };
