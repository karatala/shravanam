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
  fallback?: (url: string, signal?: AbortSignal) => Promise<{ url: string; title: string; headers: string[]; duration?: number; mediaType?: string; extension?: string; list?: boolean }>;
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
/** A filled part of a stored file: [first byte, byte after the last]. */
export type ByteRange = number[];
/** Gives a new address of the same stream after the earlier one expired. */
export type RenewStream = (signal?: AbortSignal) => Promise<{ url: string; headers?: string[]; formatId?: string }>;
export type CachedStream = { url: string; headers?: string[]; formatId?: string; size?: number; extension?: string | null; title?: string; hasVideo?: boolean; mediaType?: string };
/** One stored stream. `transfers` holds each request that runs now; `broken` means that the last missing range did not arrive. `source` is set when a player or a download opens the entry. */
export type CacheEntry = {
  key: string;
  length: number;
  extension: string | null;
  facts: { title: string; page?: string; mediaType?: string; hasVideo?: boolean };
  ranges: ByteRange[];
  lastUsed: number;
  readers: number;
  fills: number;
  transfers: Set<{ start: number; bytes: number }>;
  broken: boolean;
  source?: { url: string | null; headers: string[]; refresh?: RenewStream };
};
export type OpenEntry = CacheEntry & { source: NonNullable<CacheEntry["source"]> };
/** The media of a site recording, ready for the player or a download. */
export type SiteStream = { url: string; title: string; headers: string[]; description?: string; duration?: number; mediaType: string; extension?: string; site: ReturnType<typeof import("../src/sites/resolve.ts").siteMediaFromPage> | null; insecure?: boolean; size?: number; formatId?: string; /** The address is a list of parts (HLS), not a file. */ list?: boolean };
export type DownloadStatus = import("../src/sources.ts").DownloadItem["status"];
export type DownloadRecord = {
  id: string;
  url: string;
  name: string;
  audioOnly: boolean;
  quality: number;
  percent: number;
  status: DownloadStatus;
  filename?: string;
  /** Only for a ready file of the old development profile. */
  folder?: string;
  error?: string;
  explicit?: boolean;
  insecure?: boolean;
  trashedAt?: number;
  height?: number;
  audioBitrateKbps?: number;
  bytes?: number;
  duration?: number;
};
export type DownloadJob = { record: DownloadRecord; cancelled: boolean; next: DownloadStatus; child: import("node:child_process").ChildProcess | null; done: Promise<void> | null; killTimer: ReturnType<typeof setTimeout> | undefined; abort: AbortController };
/** What the downloads need from the player host. A test gives only some of the optional functions. */
export type DownloadMedia = {
  downloadIndex: { read: () => any[]; write: (records: DownloadRecord[]) => unknown };
  registerDownloaded?: (path: string, url: string, title: string) => unknown;
  releaseDownloaded?: (path: string, url: string) => unknown;
  openDownloaded: (path: string, url: string, audioOnly: boolean, title: string) => unknown;
  trashDays?: () => number;
  typedRecordingUrl?: (url: string) => boolean;
  cacheAudio?: (url: string, destinationFor: (extension: string, title?: string) => string, signal: AbortSignal, onProgress: (filled: number, total: number) => void) => Promise<string | null>;
  fillSiteDownload?: (source: any, stream: any, destination: string, signal: AbortSignal, onProgress: (filled: number, total: number) => void) => Promise<boolean>;
};
/** The address of a recording on YouTube or another site. A YouTube link has `videoId` and can have `start`; a link of another site has `site`. */
export type LinkSource = { id: string; url: string; videoId?: string; start?: number; site?: boolean; mediaType?: MediaKind };
/** A file that the person opened. */
export type RecentFile = { id: string; path: string; name: string; title?: string; kind: MediaKind; file?: FileIdentity };
/** A link that is being opened. The person can change `autoplay`, `position` and `audioOnly` until it plays. */
export type OpeningLink = {
  source: LinkSource;
  mediaId: string | null;
  autoplay: boolean;
  position: number | undefined;
  audioOnly: boolean | undefined;
  explicit: boolean;
  automatic: boolean;
  gap: boolean;
  abort: AbortController;
  fail: ((error: unknown) => void) | null;
  restoreQueue: (() => void) | null;
  done: Promise<void> | null;
};
/** Parts of the player host that main.js or a test can replace. */
export type MediaDependencies = {
  tables?: import("./library-tables.js").OpenTables;
  resolveYouTube?: (source: any, audioOnly: boolean, signal?: AbortSignal) => Promise<any>;
  resolveYouTubeVideo?: (source: any, signal?: AbortSignal) => Promise<any>;
  resolveSite?: (source: any, signal?: AbortSignal, tools?: PageTools) => Promise<any>;
  resolveSiteFallback?: PageTools["fallback"];
  autosave?: { interval?: number; libraryInterval?: number };
  sourceFeeds?: Partial<Parameters<typeof import("./source-feeds.js").createSourceFeeds>[0]>;
  mediaCache?: Awaited<ReturnType<typeof import("./media-cache.js").createMediaCache>> | null;
  Player?: typeof import("./mpv.js").MpvPlayer;
  chooseRelink?: Parameters<typeof import("./relink.js").createRelinker>[1];
  fetchCover?: typeof import("./youtube.js").fetchYouTubeCover;
  extractLibraryMetadata?: typeof import("./youtube.js").extractLibraryMetadata;
  clip?: Parameters<typeof import("./clip.js").createClipper>[2];
  transcription?: Parameters<typeof import("./transcription.js").createTranscription>[2];
  speech?: ProcessOptions;
  notificationAudio?: ProcessOptions;
  screenLocked?: () => boolean | undefined;
};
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
