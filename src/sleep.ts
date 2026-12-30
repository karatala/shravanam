import type { NotificationPattern } from "./notification-pattern";
import { notificationEvents, validNotificationPreferences, type NotificationEvent, type NotificationPreferences, type NotificationSound } from "./notifications";
export type TimeWindow = { enabled: boolean; start: string; end: string; days: number[] };
export type SleepSettings = { firstMinutes: number; repeatMinutes: number; signalSeconds: number; signalGain: number; reductionPercent: number; repeats: number; responseMinutes: number; schedule: TimeWindow; debugCountdown?: boolean; notifications?: NotificationPreferences };
export type SpeechSettings = { enabled: boolean; intervalMinutes: number; voice: string; phrase: string; hourFormat: 12 | 24; whilePaused: boolean; onlyWhilePaused: boolean; schedule: TimeWindow; language?: string };
export type StoredSpeechSettings = SpeechSettings | (Omit<SpeechSettings, "onlyWhilePaused"> & { onlyWhilePaused?: undefined });
export type SleepPhase = "idle" | "countdown" | "signal" | "repeat" | "paused" | "expired";
export type SleepMarker = { mediaId: string; time: number; pausedAt: number | null; resumePending?: boolean };
export type SleepActivity = "pause" | "rewind" | "seek" | "volume" | "button" | "screen" | "bookmark";
/** A row of the timeline. "ab" is a saved A-B segment of the library (its start is `time`, its end is `end`); the sleep timer never keeps it. */
export type SleepTimelineMarker = { id: string; kind: "pause" | "rewind" | "signal" | "sleep" | "bookmark" | "ab"; time: number; createdAt: number; from?: number; end?: number; label?: string };
export type SpeechVoice = { id: string; name: string; language: string };
export type SleepState = { settings: SleepSettings; speech: SpeechSettings; phase: SleepPhase; remainingSeconds: number; totalRemainingSeconds: number; repeatsDone: number; mediaId: string | null; marker: SleepMarker | null; timeline: SleepTimelineMarker[]; voices: SpeechVoice[]; error: string; notificationSettingsSupported?: boolean; notificationPatternSupported?: boolean; waitingFor?: "lock" | "playback" | "screen-state" };
export type SleepCommand = { type: "test-notification"; event: NotificationEvent } | { type: "configure"; settings: SleepSettings; speech: StoredSpeechSettings } | { type: "notifications"; notifications: NotificationPreferences } | { type: "activity"; kind: SleepActivity; time?: number; from?: number; mediaId?: string; recordMarker?: false } | { type: "marker-name"; mediaId: string; id: string; label: string } | { type: "markers-delete"; mediaId: string; ids: string[] } | { type: "markers-restore"; mediaId: string; markers: SleepTimelineMarker[] } | { type: "start" | "stop" | "respond" | "voices" | "test-voice" | "stop-notification" };
export type SleepEffect = { type: "signal-start"; seconds: number; gain: number; sound?: NotificationSound; pattern?: NotificationPattern } | { type: "reset-signal"; seconds: number; gapSeconds: number; gain: number; sound?: NotificationSound; independent?: boolean; pattern?: NotificationPattern } | { type: "notification-sound"; seconds: number; gain: number; sound: NotificationSound; pattern?: NotificationPattern } | { type: "signal-stop" | "pause" | "resume" | "speech-stop" | "notification-stop" } | { type: "seek"; time: number } | { type: "volume"; value: number } | { type: "speech"; text: string; voice: string; language?: string };
export const defaultSleepSettings: SleepSettings = { firstMinutes: 15, repeatMinutes: 5, signalSeconds: 5, signalGain: 1 / 3, reductionPercent: 30, repeats: 2, responseMinutes: 3, debugCountdown: true, schedule: { enabled: false, start: "21:00", end: "06:00", days: [0, 1, 2, 3, 4, 5, 6] } };
export const defaultSpeechSettings: SpeechSettings = { enabled: false, intervalMinutes: 30, voice: "system-default", phrase: "{hour}:{minute}", hourFormat: 24, whilePaused: false, onlyWhilePaused: true, schedule: { enabled: true, start: "09:00", end: "22:00", days: [0, 1, 2, 3, 4, 5, 6] } };

export function normalizedSleepSettings(settings: SleepSettings) {
  const result = { ...defaultSleepSettings };
  for (const key of Object.keys(defaultSleepSettings) as (keyof SleepSettings)[]) {
    if (settings[key] !== undefined) Object.assign(result, { [key]: settings[key] });
  }
  if (settings.notifications) result.notifications = JSON.parse(JSON.stringify(settings.notifications));
  return result;
}

export function normalizedSpeechSettings(settings: StoredSpeechSettings): SpeechSettings {
  const onlyWhilePaused = settings.onlyWhilePaused ?? !settings.whilePaused;
  // Keep the legacy field in configure payloads accepted by older service builds.
  return { ...settings, whilePaused: !onlyWhilePaused, onlyWhilePaused };
}

export function savedSleepPreferences(saved: { settings?: unknown; speech?: unknown; defaultsVersion?: number }) {
  const settings = normalizedSleepSettings(validSleepSettings(saved.settings) ? saved.settings : defaultSleepSettings);
  const speech = normalizedSpeechSettings(validSpeechSettings(saved.speech) ? saved.speech : defaultSpeechSettings);
  if (saved.defaultsVersion !== 1) {
    settings.debugCountdown = true;
    if (speech.voice === "Milena" || speech.voice === "system-default") {
      speech.voice = "system-default";
      delete speech.language;
      if (speech.phrase === "Сейчас {hour}:{minute}") speech.phrase = defaultSpeechSettings.phrase;
    }
  }
  return { settings, speech, defaultsVersion: 1 };
}

export function automaticSpeechVoice(voices: SpeechVoice[], requested: string, language?: string, systemLanguage = "en") {
  if (requested !== "system-default") {
    const selected = voices.find(voice => voice.id === requested);
    if (selected) return selected;
  }
  const current = (language || systemLanguage).replace(/_/g, "-").toLowerCase();
  const matches = (value: string) => voices.find(voice => voice.language.replace(/_/g, "-").toLowerCase() === value)
    ?? voices.find(voice => voice.language.replace(/_/g, "-").toLowerCase().split("-")[0] === value.split("-")[0]);
  return matches(current) ?? matches("en");
}
const finite = (value: unknown, minimum: number, maximum: number) => typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= maximum;
export function validTimeWindow(value: unknown): value is TimeWindow {
  if (!value || typeof value !== "object") return false;
  const window = value as TimeWindow;
  return typeof window.enabled === "boolean" && [window.start, window.end].every(time => typeof time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)) && Array.isArray(window.days) && window.days.length > 0 && window.days.length <= 7 && new Set(window.days).size === window.days.length && window.days.every(day => Number.isInteger(day) && day >= 0 && day <= 6);
}
export function validSleepSettings(value: unknown): value is SleepSettings {
  if (!value || typeof value !== "object") return false;
  const settings = value as SleepSettings;
  return finite(settings.firstMinutes, 1, 240) && finite(settings.repeatMinutes, 1, 60) && finite(settings.signalSeconds, 1, 30) && finite(settings.signalGain, 0, 1) && finite(settings.reductionPercent, 0, 100) && Number.isInteger(settings.repeats) && finite(settings.repeats, 0, 10) && finite(settings.responseMinutes, 0, 30) && (settings.debugCountdown === undefined || typeof settings.debugCountdown === "boolean") && (settings.notifications === undefined || validNotificationPreferences(settings.notifications)) && validTimeWindow(settings.schedule);
}
export function validSpeechSettings(value: unknown): value is StoredSpeechSettings {
  if (!value || typeof value !== "object") return false;
  const settings = value as StoredSpeechSettings;
  return typeof settings.enabled === "boolean" && Number.isInteger(settings.intervalMinutes) && finite(settings.intervalMinutes, 1, 120) && typeof settings.voice === "string" && settings.voice.length > 0 && settings.voice.length <= 256 && typeof settings.phrase === "string" && settings.phrase.trim().length > 0 && settings.phrase.length <= 256 && [12, 24].includes(settings.hourFormat) && typeof settings.whilePaused === "boolean" && (settings.onlyWhilePaused === undefined || typeof settings.onlyWhilePaused === "boolean") && (settings.language === undefined || (typeof settings.language === "string" && /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(settings.language))) && validTimeWindow(settings.schedule);
}
export function validSleepCommand(value: unknown): value is SleepCommand {
  if (!value || typeof value !== "object") return false;
  const command = value as SleepCommand;
  if (command.type === "notifications") return validNotificationPreferences(command.notifications);
  if (command.type === "test-notification") return notificationEvents.includes(command.event);
  if (command.type === "marker-name" || command.type === "markers-delete") {
    if (typeof command.mediaId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(command.mediaId)) return false;
    const markerId = (id: unknown) => typeof id === "string" && /^e-[a-z0-9-]{1,128}$/.test(id);
    return command.type === "marker-name" ? markerId(command.id) && typeof command.label === "string" && command.label.length <= 160 : Array.isArray(command.ids) && command.ids.length > 0 && command.ids.length <= 1000 && command.ids.every(markerId);
  }
  // Undo of a removal (src/recording-history.ts) gives the removed marks back as they were.
  if (command.type === "markers-restore") {
    if (typeof command.mediaId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(command.mediaId) || !Array.isArray(command.markers) || !command.markers.length || command.markers.length > 1000) return false;
    const kinds = ["pause", "rewind", "signal", "sleep", "bookmark", "ab"];
    const optional = (value: unknown) => value === undefined || finite(value, 0, Number.MAX_SAFE_INTEGER);
    return command.markers.every(marker => !!marker && typeof marker === "object" && Object.keys(marker).every(key => ["id", "kind", "time", "createdAt", "from", "end", "label"].includes(key)) && typeof marker.id === "string" && /^e-[a-z0-9-]{1,128}$/.test(marker.id) && kinds.includes(marker.kind)
      && finite(marker.time, 0, Number.MAX_SAFE_INTEGER) && finite(marker.createdAt, 0, Number.MAX_SAFE_INTEGER) && optional(marker.from) && optional(marker.end) && (marker.label === undefined || typeof marker.label === "string" && marker.label.length <= 160));
  }
  if (command.type === "activity") return ["pause", "rewind", "seek", "volume", "button", "screen", "bookmark"].includes(command.kind) && (command.time === undefined || finite(command.time, 0, Number.MAX_SAFE_INTEGER)) && (command.from === undefined || finite(command.from, 0, Number.MAX_SAFE_INTEGER)) && (command.mediaId === undefined || (typeof command.mediaId === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(command.mediaId))) && (command.recordMarker === undefined || (command.kind === "bookmark" && command.recordMarker === false));
  return ["start", "stop", "respond", "voices", "test-voice", "stop-notification"].includes(command.type) || (command.type === "configure" && validSleepSettings(command.settings) && validSpeechSettings(command.speech));
}
