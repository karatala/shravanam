// Shapes that several desktop modules share. Types only: nothing here runs.
import type { SyncState } from "../src/data/causal";
import type { FileIdentity, Library, Values } from "../src/data/model";
import type { FeedLocalState } from "../src/source-feeds";

export type LibraryStore = Awaited<ReturnType<typeof import("./library-store.js").createLibraryStore>>;
/** Programs and functions that a test replaces. */
export type ProcessOptions = { platform?: NodeJS.Platform; spawn?: typeof import("node:child_process").spawn; which?: (name: string) => string | null; language?: string };
export type MediaPlayer = Awaited<ReturnType<typeof import("./media.js").createMediaPlayer>>;
/** Reads one address. A test gives its own function. */
export type FetchPage = (url: string, options: RequestInit) => Promise<Response>;
export type NameLookup = (host: string) => Promise<{ address: string }[]>;
/** What a page read can get from its caller. `fallback` and `typed` are only for a recording page (site-media.js). */
export type PageTools = {
  fetch?: FetchPage;
  cookieHeader?: (address: string) => Promise<string | null>;
  guard?: (url: string) => Promise<void>;
  lookup?: NameLookup;
  onInsecure?: () => void;
  allowMedia?: boolean;
  typed?: boolean;
  fallback?: (url: string, signal?: AbortSignal) => Promise<{ url: string; title: string; headers: string[]; duration?: number; mediaType?: string; extension?: string }>;
};
/** What a yt-dlp run can get from its caller. */
export type DownloaderTools = {
  findDownloader?: () => Promise<string>;
  runtimeArguments?: () => string[];
  arguments?: () => string[];
  execFile?: (...values: any[]) => unknown;
  temporaryRoot?: string;
  fetchCover?: (videoId: string, signal?: AbortSignal) => Promise<string | null>;
  titleLanguage?: string;
};
export type YouTubeSource = { url: string; videoId: string };
/** A track of the open media, as mpv reports it. */
export type VideoTrack = { id: number; type: "video" | "audio" | "sub"; external?: boolean; "external-filename"?: string; removed?: boolean };
export type MediaKind = "audio" | "video";
/** The link of a key of this device (a file or an address) to a recording. */
export type StoreBinding = { mediaId: string; progressId: string; path?: string; source?: string };
/** A copy of the library with its date, kept for one step back. */
export type SavedCopy = { createdAt: number; library: Library };
/** The complete state of the library in memory. library-store.js owns its rules, library-tables.js loads and saves it. */
export type LibraryState = {
  version: 1;
  migrated: boolean;
  identity: { prefix: string; counter: number; generation: number; revision: number };
  library: Library;
  bindings: Record<string, StoreBinding>;
  previous: SavedCopy | null;
  sync?: SyncState;
  sourceFeeds?: FeedLocalState;
};
/** The recording that plays. `generation` changes when another library replaces this one. */
export type PlaybackBinding = { mediaId: string; progressId: string; generation: number };
/** A position that the library does not have yet. */
export type PendingProgress = { binding: PlaybackBinding; position: number; duration: number; completed: boolean };
/** A listening span with its record ID. */
export type HistorySpan = { id: string; value: Values["history"] };
/** A file of this device that opens in the player. */
export type LocalEntry = { key: string; name: string; kind: MediaKind; file: FileIdentity | null; path?: string };
/** An address that opens in the player. */
export type SourceEntry = { key: string; url: string; title: string; kind?: MediaKind; sourceType?: Values["source"]["sourceType"] };
