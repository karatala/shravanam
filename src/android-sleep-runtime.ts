import { createListeningHistory } from "./listening-history";
import { AdaptiveSleepTimer, savedSleepMarkers, savedTimelineMarkers, type SleepContext } from "./sleep-engine";
import { defaultSpeechSettings, validSleepSettings, validSpeechSettings, type SleepCommand } from "./sleep";

// Only this bundled entry point runs in the playback service interpreter.
let timer: AdaptiveSleepTimer;
function dispatch(input: string): string {
  const request = JSON.parse(input);
  if (request.type === "init") {
    const saved = request.saved || {};
    const settings = validSleepSettings(saved.settings) ? saved.settings : undefined;
    const speech = validSpeechSettings(saved.speech) ? saved.speech : { ...defaultSpeechSettings, voice: "system-default" };
    timer = new AdaptiveSleepTimer(settings, speech, savedSleepMarkers(saved.markers ?? {}), savedTimelineMarkers(saved.timelineMarkers));
  }
  const context: SleepContext = request.context;
  const now = request.elapsedMs;
  const date = new Date(request.wallMs);
  const oldMarker = context.mediaId ? timer.markers[context.mediaId] : null;
  const oldTimeline = context.mediaId ? timer.timelineMarkers[context.mediaId] : null;
  const effects = request.type === "command" ? timer.command(request.command as SleepCommand, context, now, date) : timer.tick(context, now, date);
  const save = request.command?.type === "configure" || (context.mediaId && (oldMarker !== timer.markers[context.mediaId] || oldTimeline !== timer.timelineMarkers[context.mediaId]));
  const active = timer.phase === "paused" || (context.playing && timer.phase !== "idle" && timer.phase !== "expired");
  const clock = Boolean(context.mediaId && (active || (timer.settings.schedule.enabled && context.playing) || (timer.speech.enabled && (context.playing || timer.speech.whilePaused))));
  return JSON.stringify({ state: timer.snapshot(), effects, clock, saved: save ? { settings: timer.settings, speech: timer.speech, markers: timer.markers, timelineMarkers: timer.timelineMarkers } : undefined });
}
const history = createListeningHistory("android");
function recordHistory(input: string): string { return JSON.stringify(history.sample(JSON.parse(input))); }

Object.assign(globalThis, { shravanamSleep: dispatch, shravanamHistory: recordHistory });
