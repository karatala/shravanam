import { validAudioEffects, type AudioEffectsSettings, type NoiseProfile } from "./audio-effects";
import { validSystemControlSettings, type SystemControlSettings } from "./system-controls";
import { validRepeatMode, type AbLoop, type RepeatMode } from "./playback-modes";
import { validNotificationButtons, type NotificationButtons } from "./notification-buttons";
import { validVolumeKeys, type VolumeKeys } from "./volume-keys";
import { validKeepDays } from "./storage-policy";
import { maxMediaDuration } from "./data/model";
import { validCoverQuality } from "./youtube-library";
export const mediaExtensions = ["mp3", "m4a", "m4b", "aac", "flac", "ogg", "opus", "wav", "mp4", "m4v", "webm", "mkv", "mov"];
export const mediaAccept = mediaExtensions.map(extension => `.${extension}`).join(",");
export type SystemControlsState = { supported: boolean; available: boolean; error: string; settings: SystemControlSettings; shortcuts: { action: string; key: string; registered: boolean }[]; capabilities?: import("./system-controls").SystemCapabilities };

export function mediaKind(name: string): "audio" | "video" | null {
  const extension = name.split(".").at(-1)?.toLowerCase() ?? "";
  if (!mediaExtensions.includes(extension)) return null;
  return ["mp4", "m4v", "webm", "mkv", "mov"].includes(extension) ? "video" : "audio";
}

export type MediaItem = { id: string; name: string; kind: "audio" | "video"; temporary?: boolean; libraryMediaId?: string };
export type PlaybackError = { code: "format" | "open" | "play" | "audio-processing" | "storage" | "missing-player" | "player-path" | "player-settings" | "iina-player" | "player" | "player-closed" | "access" | "android-player" | "library" | "library-changed" | "recent-access" | "changed-file" | "host" | "picker" | "native-drop" | "youtube-link" | "missing-downloader" | "youtube" | "youtube-live" | "youtube-refused" | "youtube-network" | "video" | "offline" | "site-auth" | "site-missing" | "site-network" | "site-format" | "site-local" | "stream-gap" | "browser-link" | "browser-link-failed" | "browser-link-effects"; name?: string };
export type PlaybackState = {
  items: MediaItem[];
  recent: MediaItem[];
  recentLinks?: MediaItem[];
  youtubeSupported?: boolean;
  videoSupported?: boolean;
  sourceBrowserSupported?: boolean;
  sourceScriptsSupported?: boolean;
  dataFolderSupported?: boolean;
  backgroundWorkSupported?: boolean;
  diagnosticsSupported?: boolean;
  downloadsSupported?: boolean;
  librarySupported?: boolean;
  sourceUrl?: string;
  volume?: number;
  offline?: boolean;
  playlistQueue?: import("./playback-queue").PlaybackQueue | null;
  playlistQueueRevision?: string;
  manualQueueSupported?: boolean;
  playlistQueueEditingSupported?: boolean;
  playlistQueueSupported?: boolean;
  currentId: string | null;
  libraryMediaId?: string | null;
  time: number;
  duration: number;
  paused: boolean;
  loading: boolean;
  /** A new link is opening while the previous recording is still loaded, so Pause and Seek work. */
  opening?: boolean;
  /** Private ID (Android) or library ID (desktop) of the recording that is opening now. The interface shows it before its audio is ready. */
  openingId?: string | null;
  openingMediaId?: string | null;
  /** Prepare the next recording of the queue before the current one ends. A host without this function omits the field. */
  preloadNext?: boolean;
  videoLoading?: boolean;
  videoError?: PlaybackError | null;
  /** The current site recording plays over plain HTTP because its site has no HTTPS. */
  insecureSource?: boolean;
  videoWindowOpen?: boolean;
  systemControls?: SystemControlsState;
  speed: number;
  effectiveSpeed?: number;
  tapeRate?: number;
  tapeIndependent?: boolean;
  audioEffectsSupported?: boolean;
  audioAuditionReady?: boolean;
  audioEffects?: AudioEffectsSettings | null;
  audioLoop?: { start: number; end: number } | null;
  /** Playback modes. A host that does not support a mode leaves its field out, and the interface hides that button. */
  repeat?: RepeatMode;
  shuffle?: boolean;
  abLoop?: AbLoop | null;
  /** The host can play the smooth start and end of a clip (the clip-fade command). An older Android package leaves this out. */
  clipFadeSupported?: boolean;
  /** Android: buttons around Play/Pause in the notification. */
  notificationButtons?: NotificationButtons;
  /** Android: what the volume keys do. An older Android package leaves this out. */
  volumeKeys?: VolumeKeys;
  noiseLearning?: boolean;
  noiseLearnedDb?: number | null;
  noiseLearnedProfile?: NoiseProfile | null;
  audioEffectsError?: string;
  backward: number;
  forward: number;
  audioOnly?: boolean;
  backend?: "mpv" | "iina" | null;
  mpvPath?: string;
  /** Desktop: the shared byte store of streamed YouTube audio and audio downloads. A limit of 0 turns it off. */
  /** keepDays: cached files that were not used longer are removed; 0 is no limit of time. */
  streamCache?: { limitBytes: number; usedBytes: number; keepDays?: number };
  /** Days after which Trash is emptied by itself. 0: never. A host without this field has no such setting. */
  trashDays?: number;
  /** Quality of downloaded covers (`[Covers] Quality`); a host without this field has no such setting. */
  coverQuality?: import("./youtube-library").CoverQuality;
  /** Streamed media kept in the private cache by web address. active: bytes are written to the cache now. */
  cachedStreams?: import("./recording-transfer").CachedStream[];
  sleep?: import("./sleep").SleepState;
  error: PlaybackError | null;
};
/** The smooth start and end of the clip that the person listens to, in seconds of the recording. Outside start..end the sound stays as it is. */
export type ClipFade = { start: number; end: number; fadeIn: number; fadeOut: number };
export type PlaybackCommand = /** Desktop: the preferred languages of the subtitles over the video. */ { type: "caption-languages"; value: string[] } | { type: "clip-fade"; id: string; value: ClipFade | null } | { type: "system-controls"; value: SystemControlSettings } | { type: "repeat"; value: RepeatMode } | { type: "shuffle" | "preload-next"; value: boolean } | { type: "ab-loop"; id: string } | { type: "ab-loop-set"; id: string; start: number; end: number } | { type: "notification-buttons"; value: NotificationButtons } | { type: "volume-keys"; value: VolumeKeys } | { type: "stream-cache" | "cache-days" | "trash-days"; value: number } | { type: "clear-cache" } | { type: "cover-quality"; value: import("./youtube-library").CoverQuality } | { type: "audio-effects"; id: string; value: AudioEffectsSettings } | { type: "audio-loop"; id: string; start: number; end: number; enabled: boolean } | { type: "audio-noise-learn"; id: string; start: number; end: number } | { type: "select" | "recent"; id: string } | { type: "toggle" } | { type: "pause"; value: boolean } | { type: "seek"; time: number; /** Only between panels of the interface: play after the player has arrived. Hosts do not get it. */ resume?: boolean } | { type: "speed"; value: number } | { type: "intervals"; backward: number; forward: number } | { type: "audio-only"; value: boolean } | { type: "open-youtube"; url: string; audioOnly?: boolean } | { type: "mpv-path"; value: string } | { type: "tape-rate"; id: string; value: number };

export const tapeCorrection = { min: 80, max: 120, neutral: 100 } as const;

export function validTapeRate(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= tapeCorrection.min && value <= tapeCorrection.max;
}

export function playbackAudioRate(speed: number, correction: number, independentPitch: boolean) {
  const pitch = correction / tapeCorrection.neutral;
  const coupled = !independentPitch && correction !== tapeCorrection.neutral;
  return { speed: coupled ? pitch : speed * pitch, pitch, preservePitch: !coupled };
}

/** The speed in the steps of the application (0.01). Android keeps a float, so its 0.8 comes as 0.800000011920929; every host value passes here before it is shown, compared or saved. */
export function playbackSpeed(value: number) {
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : 1;
}

export function initialPlaybackState(): PlaybackState {
  return { items: [], recent: [], currentId: null, time: 0, duration: 0, paused: true, loading: false, speed: 1, backward: 15, forward: 30, error: null };
}

export function validPlaybackCommand(command: PlaybackCommand): boolean {
  if (!command || typeof command !== "object") return false;
  if (command.type === "system-controls") return validSystemControlSettings(command.value);
  if (command.type === "repeat") return validRepeatMode(command.value);
  if (command.type === "notification-buttons") return validNotificationButtons(command.value);
  if (command.type === "volume-keys") return validVolumeKeys(command.value);
  if (command.type === "select" || command.type === "recent" || command.type === "ab-loop") return typeof command.id === "string";
  if (command.type === "ab-loop-set") return typeof command.id === "string" && [command.start, command.end].every(time => typeof time === "number" && Number.isFinite(time) && time >= 0 && time <= maxMediaDuration) && command.end > command.start;
  if (command.type === "toggle") return true;
  if (command.type === "open-youtube") return typeof command.url === "string" && command.url.length <= 2048 && (command.audioOnly === undefined || typeof command.audioOnly === "boolean");
  if (command.type === "audio-only" || command.type === "pause" || command.type === "shuffle" || command.type === "preload-next") return typeof command.value === "boolean";
  if (command.type === "mpv-path") return typeof command.value === "string" && command.value.length <= 32768 && !command.value.includes("\0");
  if (command.type === "clear-cache") return true;
  if (command.type === "caption-languages") return Array.isArray(command.value) && command.value.length <= 6 && command.value.every(language => typeof language === "string" && /^[A-Za-z0-9-]{2,35}$/.test(language));
  if (command.type === "cache-days" || command.type === "trash-days") return validKeepDays(command.value);
  if (command.type === "cover-quality") return validCoverQuality(command.value);
  if (command.type === "stream-cache") return Number.isSafeInteger(command.value) && command.value >= 0 && command.value <= 256 * 1024 ** 3;
  if (command.type === "seek") return Number.isFinite(command.time) && command.time >= 0;
  if (command.type === "speed") return Number.isFinite(command.value) && command.value >= 0.25 && command.value <= 3;
  if (command.type === "audio-effects") return typeof command.id === "string" && validAudioEffects(command.value);
  if (command.type === "audio-loop" || command.type === "audio-noise-learn") return typeof command.id === "string" && Number.isFinite(command.start) && Number.isFinite(command.end) && command.start >= 0 && command.end - command.start >= 0.099 && command.end - command.start <= 30 && (command.type !== "audio-loop" || typeof command.enabled === "boolean");
  if (command.type === "clip-fade") return typeof command.id === "string" && (command.value === null || !!command.value && [command.value.start, command.value.end, command.value.fadeIn, command.value.fadeOut].every(value => Number.isFinite(value) && value >= 0) && command.value.end > command.value.start && command.value.end <= maxMediaDuration && command.value.fadeIn + command.value.fadeOut <= command.value.end - command.value.start + 0.001);
  if (command.type === "tape-rate") return typeof command.id === "string" && validTapeRate(command.value);
  if (command.type === "intervals") return [command.backward, command.forward].every(value => Number.isInteger(value) && value >= 1 && value <= 600);
  return false;
}

export function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  return `${hours ? `${hours}:` : ""}${String(minutes).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export function formatPreciseTime(seconds: number): string {
  const tenths = Math.round(Math.max(0, Number.isFinite(seconds) ? seconds : 0) * 10);
  return `${formatTime(tenths / 10)}.${tenths % 10}`;
}
