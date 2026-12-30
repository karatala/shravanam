import { registerPlugin } from "@capacitor/core";
import { timedMethods } from "./timing-log";
import type { PlaybackCommand, PlaybackState } from "./playback";
import type { YouTubeLibraryMetadata } from "./youtube-library";
import type { PlaybackQueueEdit } from "./playback-queue";

import type { TrashedFile } from "./storage-policy";

export type AndroidDownload = {
  id: string; sourceId: string; url: string; title: string; audioOnly: boolean; quality: number;
  status: "queued" | "waiting" | "paused" | "downloading" | "finishing" | "cancelling" | "cancelled" | "interrupted" | "ready" | "failed";
  error: string; percent: number; downloaded: number; total: number; speed: number; eta: number; part: number; favorite?: boolean; /** Saved by the application itself and deleted by the rules of the cache. */ cached?: boolean; bytes?: number; height?: number; audioBitrateKbps?: number; duration?: number;
};
export type AndroidDownloadsState = { items: AndroidDownload[]; activeId: string | null; autoAudio?: boolean; playingId?: string | null; playingSourceId?: string | null; managementSupported?: boolean; /** Downloaded files in Trash. */ trash?: TrashedFile[] };
export type AndroidDownloadCommand = import("./offline-downloads").DownloadCommand;

type PlaylistTarget = { mediaId: string; key?: string; url?: string };
type PlaylistQueueUpdate = { revision: string } & ({ index: number; id: string; items: PlaylistTarget[] } | { index: number; mediaId: string } | { edit: PlaybackQueueEdit });

interface AndroidPlayerPlugin {
  libraryFacts(): Promise<import("./android-data").PlaybackFacts>;
  playLibrary(options: { key?: string; url?: string; time?: number; playlist?: { id: string; idx: number; items: PlaylistTarget[] } }): Promise<PlaybackState>;
  updatePlaylistQueue(options: PlaylistQueueUpdate): Promise<{ applied: boolean }>;
  libraryValues(values: import("./data/android-records").PlayerValues & { onlyPaused?: boolean }): Promise<{ applied?: boolean; stale?: boolean } | void>;
  acknowledgeHistory(options: { records: Record<string, number> }): Promise<void>;
  sleepCommand(options: { command: import("./sleep").SleepCommand }): Promise<PlaybackState>;
  chooseMedia(): Promise<PlaybackState>;
  getPlaybackState(): Promise<PlaybackState>;
  playbackCommand(options: { command: PlaybackCommand }): Promise<PlaybackState>;
  openBrowser(options: { url?: string }): Promise<void>;
  sourceScripts(options: { command?: import("./sources").SourceCommand }): Promise<import("./sources").SourceState>;
  sourcePlaybackHistory(): Promise<{ items: import("./sources").BrowserMediaVisit[] }>;
  showDiagnostics(): Promise<void>;
  readDiagnostics(): Promise<{ report: string }>;
  readSourceClipboard(): Promise<{ text: string }>;
  copySourceLink(options: { url: string }): Promise<void>;
  languagePreferences(): Promise<{ device: string[]; keyboard: string[]; preference: import("./app-language").AppLanguagePreference | null }>;
  setInterfaceLanguage(options: { preference: import("./app-language").AppLanguagePreference }): Promise<void>;
  youtubeLibraryMetadata(options: { url: string; language: string; comments?: boolean; limit?: number }): Promise<YouTubeLibraryMetadata>;
  /** The large cover of the chosen quality from the cover cache of this device (src/cover-cache.ts); an older APK rejects it. */
  youtubeCover(options: { videoId: string; limitBytes: number }): Promise<{ thumbnail: string | null }>;
  /** Texts of a site page that native code read to open the recording; empty when it read no page. An older APK rejects it. */
  siteTexts(options: { url: string }): Promise<import("./sites/materials").SitePageTexts>;
  getDownloads(): Promise<AndroidDownloadsState>;
  downloadCommand(options: { command: AndroidDownloadCommand }): Promise<AndroidDownloadsState>;
  /** Deletes downloads, cached audio and files from the library folder of deleted recordings. `keys`: the player IDs of these recordings. */
  removeRecordingFiles(options: { urls: string[]; keys: string[] }): Promise<void>;
  openDownload(options: { id: string; audioOnly: boolean }): Promise<PlaybackState>;
  /** Older APKs reject these four methods. */
  youtubeLinks(): Promise<YouTubeLinksState>;
  setYoutubeLinks(options: { enabled: boolean }): Promise<YouTubeLinksState>;
  openLinkSettings(): Promise<void>;
  openInYoutubeApp(options: { url: string }): Promise<void>;
}
/** enabled: Shravanam offers itself for YouTube links. selected: the user chose Shravanam in the system "Open by default" page; absent when Android cannot tell. */
export type YouTubeLinksState = { supported: boolean; enabled: boolean; selected?: boolean | null };

export const androidPlayer = timedMethods("android", registerPlugin<AndroidPlayerPlugin>("ShravanamPlayer"));
