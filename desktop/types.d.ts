// Shapes that several desktop modules share. Types only: nothing here runs.
import type { SyncState } from "../src/data/causal";
import type { FileIdentity, Library, Values } from "../src/data/model";
import type { FeedLocalState } from "../src/source-feeds";

export type LibraryStore = Awaited<ReturnType<typeof import("./library-store.js").createLibraryStore>>;
/** Programs and functions that a test replaces. */
export type ProcessOptions = { platform?: NodeJS.Platform; spawn?: typeof import("node:child_process").spawn; which?: (name: string) => string | null; language?: string };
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
