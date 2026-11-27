import { validNotificationPattern, type NotificationPattern } from "./notification-pattern";
export const notificationEvents = ["reset", "signal", "sleep", "countdown", "clock", "bookmark", "pause", "rewind"] as const;
export const notificationSounds = ["brown", "white", "tone"] as const;
export type NotificationEvent = typeof notificationEvents[number];
export type NotificationSound = typeof notificationSounds[number];
export type EventNotification = { sound: boolean; soundId: NotificationSound; speech: boolean; text: string; pattern?: NotificationPattern };
export type NotificationPreferences = Record<NotificationEvent, EventNotification>;

export function defaultNotificationPreferences(russian = false): NotificationPreferences {
  return {
    reset: { sound: true, soundId: "brown", speech: false, text: russian ? "Таймер сброшен" : "Timer reset" },
    signal: { sound: true, soundId: "brown", speech: false, text: russian ? "Вы ещё не спите?" : "Are you still awake?" },
    sleep: { sound: false, soundId: "tone", speech: false, text: russian ? "Воспроизведение остановлено" : "Playback paused" },
    countdown: { sound: false, soundId: "tone", speech: true, text: "{minutes}" },
    clock: { sound: false, soundId: "tone", speech: false, text: "{hour}:{minute}" },
    bookmark: { sound: false, soundId: "tone", speech: false, text: russian ? "Закладка" : "Bookmark" },
    pause: { sound: false, soundId: "tone", speech: false, text: russian ? "Пауза" : "Paused" },
    rewind: { sound: false, soundId: "tone", speech: false, text: russian ? "Назад" : "Rewind" },
  };
}

export function notificationPreferences(settings: { notifications?: NotificationPreferences; debugCountdown?: boolean }, speech: { enabled: boolean; phrase: string; language?: string }, russian = speech.language?.toLowerCase().startsWith("ru") ?? false): NotificationPreferences {
  const result = defaultNotificationPreferences(russian);
  result.countdown.speech = settings.debugCountdown !== false;
  result.clock.speech = speech.enabled;
  result.clock.text = speech.phrase;
  if (settings.notifications) for (const event of notificationEvents) result[event] = JSON.parse(JSON.stringify(settings.notifications[event]));
  return result;
}

export function validNotificationPreferences(value: unknown): value is NotificationPreferences {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const settings = value as NotificationPreferences;
  return Object.keys(settings).length === notificationEvents.length && notificationEvents.every(event => {
    const item = settings[event];
    return item && typeof item.sound === "boolean" && notificationSounds.includes(item.soundId) && typeof item.speech === "boolean" && typeof item.text === "string" && (!item.speech || item.text.trim().length > 0) && item.text.length <= 256 && (item.pattern === undefined || validNotificationPattern(item.pattern));
  });
}

export function notificationText(template: string, values: { minutes: number; hour: number; minute: number }) {
  return template.split("{minutes}").join(String(values.minutes)).split("{hour}").join(String(values.hour)).split("{minute}").join(("0" + values.minute).slice(-2));
}

export function notificationSoundSamples(sound: NotificationSound, seconds = 30) {
  const rate = 8000;
  const result = new Int16Array(Math.max(1, Math.min(30 * rate, Math.round(seconds * rate))));
  let seed = 1, level = 0;
  for (let idx = 0; idx < result.length; idx++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const white = seed / 2147483648 - 1;
    level = (level + 0.02 * white) / 1.02;
    const sample = sound === "tone" ? Math.sin(idx * 2 * Math.PI * 440 / rate) * 0.28 : sound === "white" ? white * 0.25 : level * 3.5;
    result[idx] = Math.round(Math.max(-1, Math.min(1, sample)) * 32767);
  }
  return result;
}
