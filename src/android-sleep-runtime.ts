import { compileAudioEffects, defaultAudioEffects, validAudioEffects } from "./audio-effects";
import { parseSourceScriptMetadata, sourceScriptPreload, sourceScriptOrigins } from "./source-script-policy";
import { notificationPatternPcmBase64 } from "./notification-pattern";
import { createListeningHistory } from "./listening-history";
import { AdaptiveSleepTimer, savedSleepMarkers, savedTimelineMarkers, type SleepContext } from "./sleep-engine";
import { automaticSpeechVoice, savedSleepPreferences, validSleepSettings, validSpeechSettings, type SleepCommand } from "./sleep";

// Only this bundled entry point runs in the playback service interpreter.
let timer: AdaptiveSleepTimer;
function dispatch(input: string): string {
  const request = JSON.parse(input);
  let canMigrate = true;
  if (request.type === "init") {
    const saved = request.saved || {};
    canMigrate = (saved.settings === undefined && saved.speech === undefined) || (validSleepSettings(saved.settings) && validSpeechSettings(saved.speech));
    const { settings, speech } = savedSleepPreferences(saved);
    timer = new AdaptiveSleepTimer(settings, speech, savedSleepMarkers(saved.markers ?? {}), savedTimelineMarkers(saved.timelineMarkers));
  }
  const context: SleepContext = request.context;
  const now = request.elapsedMs;
  const date = new Date(request.wallMs);
  const oldMarker = context.mediaId ? timer.markers[context.mediaId] : null;
  const oldTimeline = context.mediaId ? timer.timelineMarkers[context.mediaId] : null;
  const resumePosition = request.type === "resume" ? timer.resumePosition(context, date.getTime()) : null;
  const effects = request.type === "resume" ? [] : request.type === "command" ? timer.command(request.command as SleepCommand, context, now, date) : timer.tick(context, now, date);
  const save = (request.type === "init" && !request.keepSaved && canMigrate) || request.command?.type === "configure" || request.command?.type === "notifications" || (context.mediaId && (oldMarker !== timer.markers[context.mediaId] || oldTimeline !== timer.timelineMarkers[context.mediaId]));
  const active = timer.phase === "paused" || (context.playing && timer.phase !== "idle" && timer.phase !== "expired");
  const clock = Boolean(context.mediaId && (active || (timer.settings.schedule.enabled && context.playing) || (timer.clockNotificationsEnabled() && (context.playing || timer.speech.whilePaused))));
  return JSON.stringify({ state: timer.snapshot(), effects, clock, ...(resumePosition === null ? {} : { resumePosition }), saved: save ? { defaultsVersion: 1, settings: timer.settings, speech: timer.speech, markers: timer.markers, timelineMarkers: timer.timelineMarkers } : undefined });
}
const history = createListeningHistory("android");
function recordHistory(input: string): string { return JSON.stringify(history.sample(JSON.parse(input))); }

function selectVoice(input: string): string {
  const request = JSON.parse(input);
  return JSON.stringify(automaticSpeechVoice(request.voices, request.voice, request.language, request.systemLanguage)?.id ?? null);
}
let patternCache: { key: string; value: string }[] = [];
function patternAudio(input: string): string {
  const effect = JSON.parse(input);
  const key = JSON.stringify([effect.pattern, effect.type === "signal-start" ? effect.seconds : 30]);
  const cached = patternCache.find(item => item.key === key);
  if (cached) return cached.value;
  const value = notificationPatternPcmBase64(effect.pattern, effect.type === "signal-start" ? effect.seconds : 30);
  patternCache = [...patternCache.slice(-7), { key, value }];
  return value;
}
Object.assign(globalThis, { shravanamPatternAudio: patternAudio, shravanamSleep: dispatch, shravanamHistory: recordHistory, shravanamVoice: selectVoice });

(globalThis as any).shravanamAudioEffects = (raw: string) => {
  const input = JSON.parse(raw);
  if (input.type === "learned-settings") {
    const saved = input.settings ?? defaultAudioEffects;
    const settings = { ...saved, noise: { ...saved.noise, floorDb: Math.round(input.level * 10) / 10, profile: input.profile } };
    if (!validAudioEffects(settings)) throw new Error("Invalid learned noise profile");
    return JSON.stringify(settings);
  }
  return JSON.stringify(compileAudioEffects(input.settings ?? defaultAudioEffects, input.sampleRate));
};
(globalThis as any).shravanamSourceScriptPolicy = (raw: string) => { const input = JSON.parse(raw); return JSON.stringify(input.type === "parse" ? parseSourceScriptMetadata(input.source, input.name, false) : input.type === "origins" ? { origins: sourceScriptOrigins(input.scripts) } : { source: sourceScriptPreload(input.scripts) }); };
