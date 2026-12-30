import { defaultSleepSettings, defaultSpeechSettings, normalizedSleepSettings, normalizedSpeechSettings, validSleepSettings, validSpeechSettings, validSleepCommand, type SleepCommand, type SleepEffect, type SleepMarker, type SleepTimelineMarker, type SleepPhase, type SleepSettings, type SleepState, type SpeechSettings, type StoredSpeechSettings, type TimeWindow } from "./sleep";
import { notificationPreferences, notificationText, type NotificationEvent } from "./notifications";
import { sleepResumePosition } from "./sleep-resume";

export type SleepContext = { mediaId: string | null; time: number; playing: boolean; volume: number; available?: boolean; screenLocked?: boolean };
const clone = <Value>(value: Value): Value => JSON.parse(JSON.stringify(value));
const volumeValue = (value: number) => Math.min(100, Math.max(0, Number.isFinite(value) ? value : 100));
export const badSettings = () => new Error("Cannot save timer settings. Use minutes from 1 to 240 and a time such as 21:00. / Не удалось сохранить настройки таймера. Укажите от 1 до 240 минут и время в виде 21:00.");

export function scheduleKey(date: Date, schedule: TimeWindow) {
  if (!schedule.enabled) return schedule.days.includes(date.getDay()) ? "all" : null;
  const minute = date.getHours() * 60 + date.getMinutes();
  const toMinutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
  const start = toMinutes(schedule.start);
  const end = toMinutes(schedule.end);
  const anchor = new Date(date.getTime());
  if (start < end && (minute < start || minute >= end)) return null;
  if (start > end) {
    if (minute >= end && minute < start) return null;
    if (minute < end) anchor.setDate(anchor.getDate() - 1);
  }
  if (!schedule.days.includes(anchor.getDay())) return null;
  return `${anchor.getFullYear()}-${anchor.getMonth()}-${anchor.getDate()}`;
}

export function spokenTime(date: Date, settings: SpeechSettings) {
  const hour = settings.hourFormat === 12 ? date.getHours() % 12 || 12 : date.getHours();
  return settings.phrase.split("{hour}").join(String(hour)).split("{minute}").join(("0" + date.getMinutes()).slice(-2));
}

export class AdaptiveSleepTimer {
  settings: SleepSettings;
  speech: SpeechSettings;
  markers: Record<string, SleepMarker>;
  timelineMarkers: Record<string, SleepTimelineMarker[]>;
  phase: SleepPhase;
  remainingSeconds: number;
  repeatsDone: number;
  mediaId: string | null;
  baseVolume: number;
  private lastVolume: number;
  private lastNow: number | null;
  private lastWall: number | null;
  private lastPlaying: boolean;
  private seenPlaying: boolean;
  private signalActive: boolean;
  scheduleStarted: string | null;
  private speechBucket: string | null;
  private markerSequence: number;
  private debugMinutes: number;
  private resetSoundAt: number;
  private lastScreenLocked: boolean | undefined;
  private lastCounting: boolean;
  private waitingFor: SleepState["waitingFor"];
  private pauseSpeechPending: boolean;
  /**
   * The signals of the running sequence (owner decision of 2026-12-28). They become "signal" markers (probable sleep) only when the sequence ends with the sleep pause;
   * a response, a stop or another recording drops them, so an interrupted sequence leaves no signal marker. They stay in memory: a restart of the process ends the sequence too.
   */
  private pendingSignals: { time: number; createdAt: number }[];

  constructor(settings = defaultSleepSettings, speech: StoredSpeechSettings = defaultSpeechSettings, markers: Record<string, SleepMarker> = {}, timelineMarkers: Record<string, SleepTimelineMarker[]> = {}) {
    this.settings = clone(normalizedSleepSettings(settings));
    this.speech = clone(normalizedSpeechSettings(speech));
    this.markers = clone(markers);
    this.timelineMarkers = clone(timelineMarkers);
    this.markerSequence = Object.keys(timelineMarkers).reduce((total, key) => total + timelineMarkers[key].length, 0);
    this.debugMinutes = 0;
    this.resetSoundAt = -Infinity;
    this.lastScreenLocked = undefined;
    this.lastCounting = false;
    this.waitingFor = undefined;
    this.pauseSpeechPending = false;
    this.pendingSignals = [];
    this.phase = "idle";
    this.remainingSeconds = 0;
    this.repeatsDone = 0;
    this.mediaId = null;
    this.baseVolume = 100;
    this.lastVolume = 100;
    this.lastNow = null;
    this.lastWall = null;
    this.lastPlaying = false;
    this.seenPlaying = false;
    this.signalActive = false;
    this.scheduleStarted = null;
    this.speechBucket = null;
  }
  snapshot(): SleepState {
    return { settings: clone(this.settings), speech: clone(this.speech), phase: this.phase, remainingSeconds: Math.max(0, this.remainingSeconds), totalRemainingSeconds: this.totalRemainingSeconds(), repeatsDone: this.repeatsDone, mediaId: this.mediaId, marker: this.mediaId ? clone(this.markers[this.mediaId] ?? null) : null, timeline: this.mediaId ? clone(this.timelineMarkers[this.mediaId] ?? []) : [], voices: [], error: "", notificationSettingsSupported: true, notificationPatternSupported: true, ...(this.waitingFor ? { waitingFor: this.waitingFor } : {}) };
  }
  clockNotificationsEnabled() { const setting = notificationPreferences(this.settings, this.speech).clock; return setting.sound || setting.speech; }
  canAnnounceClock(context: SleepContext) {
    return !!context.mediaId && context.available !== false && (context.playing ? !this.speech.onlyWhilePaused : this.seenPlaying) && this.clockNotificationsEnabled();
  }
  private notify(event: NotificationEvent, date: Date, seconds = 0.2): SleepEffect[] {
    const setting = notificationPreferences(this.settings, this.speech)[event];
    const effects: SleepEffect[] = [];
    const sound = { ...(setting.soundId === "brown" ? {} : { sound: setting.soundId }), ...(setting.pattern ? { pattern: clone(setting.pattern) } : {}) };
    if (setting.sound) {
      if (event === "reset") effects.push({ type: "reset-signal", seconds: 0.12, gapSeconds: 0.12, gain: this.settings.signalGain, ...sound });
      else if (event === "signal") effects.push({ type: "signal-start", seconds, gain: this.settings.signalGain, ...sound });
      else effects.push({ type: "notification-sound", seconds, gain: this.settings.signalGain, sound: setting.soundId, ...(setting.pattern ? { pattern: clone(setting.pattern) } : {}) });
    }
    if (setting.speech) effects.push({ type: "speech", text: notificationText(setting.text, { minutes: Math.ceil(this.totalRemainingSeconds() / 60), hour: this.speech.hourFormat === 12 ? date.getHours() % 12 || 12 : date.getHours(), minute: date.getMinutes() }), voice: this.speech.voice, ...(this.speech.language ? { language: this.speech.language } : {}) });
    return effects;
  }
  private canCount(context: SleepContext) { return !!context.mediaId && context.playing && context.available !== false && context.screenLocked === true; }
  private waitReason(context: SleepContext): SleepState["waitingFor"] {
    if (!["countdown", "repeat", "signal"].includes(this.phase)) return undefined;
    if (!context.mediaId || !context.playing || context.available === false) return "playback";
    return context.screenLocked === true ? undefined : context.screenLocked === false ? "lock" : "screen-state";
  }
  private totalRemainingSeconds() {
    const repeats = Math.max(0, this.settings.repeats - this.repeatsDone);
    if (this.phase === "countdown") return Math.max(0, this.remainingSeconds) + repeats * this.settings.repeatMinutes * 60 + (repeats + 1) * this.settings.signalSeconds;
    if (this.phase === "repeat") return Math.max(0, this.remainingSeconds) + Math.max(0, repeats - 1) * this.settings.repeatMinutes * 60 + repeats * this.settings.signalSeconds;
    if (this.phase === "signal") return Math.max(0, this.remainingSeconds) + repeats * (this.settings.repeatMinutes * 60 + this.settings.signalSeconds);
    return 0;
  }
  configure(settings: SleepSettings, speech: StoredSpeechSettings) {
    if (!validSleepSettings(settings) || !validSpeechSettings(speech)) throw badSettings();
    this.settings = clone(normalizedSleepSettings(settings));
    this.speech = clone(normalizedSpeechSettings(speech));
    this.speechBucket = null;
  }
  private addMarker(kind: SleepTimelineMarker["kind"], context: SleepContext, createdAt: number, from?: number) {
    if (!context.mediaId) return;
    const marker: SleepTimelineMarker = { id: `e-${createdAt.toString(36)}-${(++this.markerSequence).toString(36)}`, kind, time: kind === "rewind" ? from ?? context.time : context.time, createdAt, ...(from === undefined ? {} : { from }) };
    this.timelineMarkers[context.mediaId] = [...(this.timelineMarkers[context.mediaId] ?? []), marker];
  }
  activity(command: Extract<SleepCommand, { type: "activity" }>, context: SleepContext, now: number, wallDate: Date) {
    if (command.mediaId !== undefined && command.mediaId !== context.mediaId) return [];
    this.pauseSpeechPending = false;
    const position = { ...context, time: command.time ?? context.time };
    if (command.recordMarker !== false && ["pause", "rewind", "bookmark"].includes(command.kind)) this.addMarker(command.kind as SleepTimelineMarker["kind"], position, wallDate.getTime(), command.kind === "rewind" ? command.from : undefined);
    if (!context.mediaId) return [];
    if (["seek", "rewind"].includes(command.kind)) {
      const marker = this.markers[context.mediaId];
      if (marker && marker.pausedAt !== null) this.markers[context.mediaId] = { ...marker, resumePending: false };
    }
    if (this.markers[context.mediaId]?.pausedAt === null) delete this.markers[context.mediaId];
    const alerts = ["pause", "rewind", "bookmark"].includes(command.kind) ? this.notify(command.kind as NotificationEvent, wallDate) : [];
    if (this.phase === "idle") {
      if (command.kind === "pause") {
        this.pauseSpeechPending = context.playing && alerts.some(effect => effect.type === "speech");
        return [{ type: "speech-stop" } as SleepEffect, ...alerts];
      }
      return alerts;
    }
    if (this.settings.schedule.enabled && !scheduleKey(wallDate, this.settings.schedule)) return [...this.stop(context, true), ...alerts];
    const baseVolume = this.baseVolume;
    const effects = this.start({ ...context, volume: baseVolume }, now, wallDate);
    effects.push({ type: "volume", value: baseVolume });
    this.lastVolume = baseVolume;
    const result = [...effects, ...alerts];
    if (command.kind === "pause") {
      for (const effect of result) if (effect.type === "reset-signal") effect.independent = true;
      this.pauseSpeechPending = context.playing && result.some(effect => effect.type === "speech");
    }
    return result;
  }
  start(context: SleepContext, now = Date.now(), wallDate = new Date()) {
    const window = this.settings.schedule.enabled ? scheduleKey(wallDate, this.settings.schedule) : null;
    if (this.settings.schedule.enabled && !window) return this.stop(context, true);
    if (!context.mediaId) throw new Error("Cannot start the sleep timer. Open an audio or video file first. / Не удалось включить таймер сна. Сначала откройте аудио или видео.");
    if (this.markers[context.mediaId]?.pausedAt === null) delete this.markers[context.mediaId];
    const effects: SleepEffect[] = this.signalActive ? [{ type: "signal-stop" }, { type: "speech-stop" }] : [{ type: "speech-stop" }];
    this.phase = "countdown";
    if (this.settings.schedule.enabled) this.scheduleStarted = window;
    this.remainingSeconds = this.settings.firstMinutes * 60;
    this.repeatsDone = 0;
    this.mediaId = context.mediaId;
    this.baseVolume = volumeValue(context.volume);
    this.lastVolume = this.baseVolume;
    this.lastNow = now;
    this.lastPlaying = context.playing;
    this.signalActive = false;
    this.pauseSpeechPending = false;
    this.pendingSignals = [];
    this.debugMinutes = Math.ceil(this.totalRemainingSeconds() / 60);
    this.lastScreenLocked = context.screenLocked;
    this.lastCounting = this.canCount(context);
    this.waitingFor = this.waitReason(context);
    if (now - this.resetSoundAt >= 750) {
      effects.push(...this.notify("reset", wallDate));
      this.resetSoundAt = now;
    }
    return effects;
  }
  stop(context: SleepContext, restoreExpiredVolume = false) {
    const mediaId = this.mediaId ?? context.mediaId;
    if (mediaId && this.markers[mediaId]?.pausedAt === null) delete this.markers[mediaId];
    const effects: SleepEffect[] = [{ type: "signal-stop" }, { type: "speech-stop" }];
    if (this.phase !== "idle" && (this.phase !== "expired" || restoreExpiredVolume)) effects.push({ type: "volume", value: this.baseVolume });
    this.phase = "idle";
    this.remainingSeconds = 0;
    this.signalActive = false;
    this.pauseSpeechPending = false;
    this.pendingSignals = [];
    this.lastCounting = false;
    this.waitingFor = undefined;
    this.lastVolume = context.volume;
    return effects;
  }
  respond(context: SleepContext, now = Date.now(), wallNow = Date.now()) {
    if (["idle", "expired"].includes(this.phase)) return [];
    const resume = this.phase === "paused";
    const position = resume ? this.resumePosition(context, wallNow) : null;
    const baseVolume = this.baseVolume;
    const effects: SleepEffect[] = this.start({ ...context, volume: baseVolume }, now, new Date(wallNow));
    if (position !== null) effects.push({ type: "seek", time: position });
    effects.push({ type: "volume", value: baseVolume });
    if (resume) effects.push({ type: "resume" });
    return effects;
  }
  resumePosition(context: SleepContext, wallNow = Date.now()) {
    const marker = context.mediaId ? this.markers[context.mediaId] : undefined;
    const position = sleepResumePosition(marker, context.mediaId ? this.timelineMarkers[context.mediaId] ?? [] : [], context.mediaId, context.time, this.settings.firstMinutes, wallNow);
    if (context.mediaId && marker && marker.pausedAt !== null) this.markers[context.mediaId] = { ...marker, resumePending: false };
    return position;
  }
  command(command: SleepCommand, context: SleepContext, now: number, wallDate: Date): SleepEffect[] {
    if (!validSleepCommand(command)) throw badSettings();
    switch (command.type) {
      case "stop-notification": return [{ type: "notification-stop" }, { type: "speech-stop" }];
      case "test-notification": return this.notify(command.event, wallDate, command.event === "signal" ? this.settings.signalSeconds : 0.2).map(effect => effect.type === "signal-start" ? { ...effect, type: "notification-sound", sound: effect.sound ?? "brown" } : effect.type === "reset-signal" ? { ...effect, independent: true } : effect);
      case "notifications": {
        const previous = notificationPreferences(this.settings, this.speech).signal;
        this.settings.notifications = clone(command.notifications);
        this.settings.debugCountdown = command.notifications.countdown.speech;
        this.speech.enabled = command.notifications.clock.speech || command.notifications.clock.sound;
        this.speech.phrase = command.notifications.clock.text.trim() || defaultSpeechSettings.phrase;
        this.speechBucket = null;
        if (this.settings.schedule.enabled && !scheduleKey(wallDate, this.settings.schedule) && this.phase !== "idle") return this.stop(context, true);
        const signal = command.notifications.signal;
        if (this.phase === "signal" && this.canCount(context) && (previous.sound !== signal.sound || previous.soundId !== signal.soundId || JSON.stringify(previous.pattern) !== JSON.stringify(signal.pattern))) {
          const effects: SleepEffect[] = [{ type: "signal-stop" }];
          if (signal.sound) effects.push({ type: "signal-start", seconds: Math.max(0.1, this.remainingSeconds), gain: this.settings.signalGain, ...(signal.soundId === "brown" ? {} : { sound: signal.soundId }), ...(signal.pattern ? { pattern: clone(signal.pattern) } : {}) });
          return effects;
        }
        return [];
      }
      case "marker-name": {
        if (command.mediaId !== context.mediaId) return [];
        const timeline = this.timelineMarkers[command.mediaId];
        if (!timeline?.some(marker => marker.id === command.id)) return [];
        this.timelineMarkers[command.mediaId] = timeline.map(marker => marker.id === command.id ? { ...marker, label: command.label.trim() } : marker);
        return [];
      }
      case "markers-delete": {
        if (command.mediaId !== context.mediaId) return [];
        const timeline = this.timelineMarkers[command.mediaId];
        if (!timeline) return [];
        const selected = new Set(command.ids);
        // The interface asks before it removes a named marker, so every selected kind and name can go.
        const removed = timeline.filter(marker => selected.has(marker.id));
        if (!removed.length) return [];
        this.timelineMarkers[command.mediaId] = timeline.filter(marker => !removed.includes(marker));
        const sleep = this.markers[command.mediaId];
        if (sleep && removed.some(marker => (marker.kind === "signal" && marker.time === sleep.time) || (marker.kind === "sleep" && marker.time === sleep.pausedAt))) delete this.markers[command.mediaId];
        return [];
      }
      case "markers-restore": {
        if (command.mediaId !== context.mediaId) return [];
        const timeline = this.timelineMarkers[command.mediaId] ?? [], present = new Set(timeline.map(marker => marker.id));
        const restored = command.markers.filter(marker => !present.has(marker.id)).map(marker => clone(marker));
        if (!restored.length) return [];
        this.timelineMarkers[command.mediaId] = [...timeline, ...restored].sort((first, second) => first.createdAt - second.createdAt || first.time - second.time);
        return [];
      }
      case "configure": {
        const changed = JSON.stringify(this.settings) !== JSON.stringify(normalizedSleepSettings(command.settings));
        this.configure(command.settings, command.speech);
        return changed ? this.activity({ type: "activity", kind: "button" }, context, now, wallDate) : [];
      }
      case "start": return this.start(context, now, wallDate);
      case "stop": this.scheduleStarted = scheduleKey(wallDate, this.settings.schedule); return this.stop(context);
      case "respond": return this.respond(context, now, wallDate.getTime());
      case "activity": return this.activity(command, context, now, wallDate);
      case "test-voice": return [{ type: "speech", text: spokenTime(wallDate, this.speech), voice: this.speech.voice, ...(this.speech.language ? { language: this.speech.language } : {}) }];
      case "voices": return [];
    }
  }
  tick(context: SleepContext, now = Date.now(), wallDate = new Date()) {
    const effects: SleepEffect[] = [];
    let elapsed = this.lastNow === null ? 0 : Math.max(0, (now - this.lastNow) / 1000);
    const responseElapsed = elapsed;
    const wasPlaying = this.lastPlaying;
    const wasLocked = this.lastScreenLocked;
    const wasCounting = this.lastCounting;
    const counting = this.canCount(context);
    const wallElapsed = this.lastWall === null ? 0 : Math.max(0, (wallDate.getTime() - this.lastWall) / 1000);
    const volume = volumeValue(context.volume);
    this.lastNow = now;
    this.lastWall = wallDate.getTime();
    this.lastPlaying = context.playing;
    this.lastScreenLocked = context.screenLocked;
    this.lastCounting = counting;
    const window = scheduleKey(wallDate, this.settings.schedule);
    if (this.settings.schedule.enabled && this.phase !== "idle" && (!window || window !== this.scheduleStarted)) {
      effects.push(...this.stop(context, true));
      elapsed = 0;
    }
    if (context.mediaId !== this.mediaId) {
      this.seenPlaying = false;
      this.pauseSpeechPending = false;
      effects.push({ type: "speech-stop" });
      if (!["idle", "expired"].includes(this.phase) && context.mediaId) {
        const baseVolume = this.baseVolume;
        effects.push(...this.start({ ...context, volume: baseVolume }, now, wallDate), { type: "volume", value: baseVolume });
      }
      else if (!context.mediaId) { this.phase = "idle"; this.remainingSeconds = 0; this.signalActive = false; this.pendingSignals = []; this.mediaId = null; effects.push({ type: "signal-stop" }); }
      else this.mediaId = context.mediaId;
      elapsed = 0;
    }
    if (context.playing) this.seenPlaying = true;
    if (this.phase === "idle" && this.settings.schedule.enabled && window && window !== this.scheduleStarted && context.playing && context.mediaId) {
      this.scheduleStarted = window;
      const restoredVolume = effects.reduce((current, effect) => effect.type === "volume" ? effect.value : current, volume);
      effects.push(...this.start({ ...context, volume: restoredVolume }, now, wallDate));
      elapsed = 0;
    }
    if (wasLocked === true && context.screenLocked !== true && this.phase !== "idle" && context.mediaId) effects.push(...this.activity({ type: "activity", kind: "screen" }, context, now, wallDate));
    if (!counting || !wasCounting) elapsed = 0;
    if (!["idle", "expired"].includes(this.phase) && Math.abs(volume - this.lastVolume) > 0.5 && !effects.some(effect => effect.type === "volume")) { effects.push(...this.activity({ type: "activity", kind: "volume" }, context, now, wallDate)); elapsed = 0; }
    this.lastVolume = volume;
    for (const effect of effects) if (effect.type === "volume") this.lastVolume = effect.value;
    if (["paused", "expired"].includes(this.phase) && context.playing && !wasPlaying) {
      const baseVolume = this.baseVolume;
      effects.push(...this.start({ ...context, volume: baseVolume }, now, wallDate), { type: "volume", value: baseVolume });
      this.lastVolume = baseVolume;
    }
    if (this.phase === "paused") {
      this.remainingSeconds -= Math.max(responseElapsed, wallElapsed);
      if (this.remainingSeconds <= 0) { this.phase = "expired"; this.remainingSeconds = 0; }
    } else if (counting && wasCounting && context.mediaId && !["idle", "expired"].includes(this.phase)) {
      const played = Math.min(2, elapsed);
      this.remainingSeconds -= played;
      if (this.remainingSeconds <= 0) {
        if (this.phase === "signal") {
          effects.push({ type: "signal-stop" });
          this.signalActive = false;
          if (this.repeatsDone >= this.settings.repeats) {
            this.phase = "paused";
            this.remainingSeconds = this.settings.responseMinutes * 60;
            this.markers[context.mediaId] = { ...this.markers[context.mediaId], mediaId: context.mediaId, pausedAt: context.time, resumePending: true };
            // The sequence ended with sleep: its signals become probable sleep markers, then the stop marker follows.
            for (const signal of this.pendingSignals) this.addMarker("signal", { ...context, time: signal.time }, signal.createdAt);
            this.pendingSignals = [];
            this.addMarker("sleep", context, wallDate.getTime(), this.markers[context.mediaId].time);
            effects.push({ type: "speech-stop" }, { type: "pause" });
            const feedback = this.notify("sleep", wallDate);
            effects.push(...feedback);
            this.pauseSpeechPending = context.playing && feedback.some(effect => effect.type === "speech");
          } else { this.phase = "repeat"; this.remainingSeconds = this.settings.repeatMinutes * 60; }
        } else {
          if (this.phase === "repeat") {
            this.repeatsDone++;
            this.lastVolume = volume * (1 - this.settings.reductionPercent / 100);
            effects.push({ type: "volume", value: this.lastVolume });
          } else this.markers[context.mediaId] = { mediaId: context.mediaId, time: context.time, pausedAt: null };
          this.phase = "signal";
          this.pendingSignals.push({ time: context.time, createdAt: wallDate.getTime() });
          this.remainingSeconds = this.settings.signalSeconds;
          this.signalActive = true;
          effects.push({ type: "speech-stop" }, ...this.notify("signal", wallDate, this.remainingSeconds));
        }
      } else if (this.phase === "signal" && !this.signalActive) {
        this.signalActive = true;
        effects.push(...this.notify("signal", wallDate, this.remainingSeconds));
      }
    }
    if (!counting && this.signalActive) { this.signalActive = false; effects.push({ type: "signal-stop" }); }
    if (!context.playing && wasPlaying) {
      if (this.speech.onlyWhilePaused && !this.pauseSpeechPending) effects.push({ type: "speech-stop" });
      this.pauseSpeechPending = false;
    } else if (context.playing && !wasPlaying && this.speech.onlyWhilePaused && this.clockNotificationsEnabled()) {
      if (!effects.some(effect => effect.type === "speech-stop")) effects.push({ type: "speech-stop" });
    }
    const minutes = Math.ceil(this.totalRemainingSeconds() / 60);
    if (minutes < this.debugMinutes) {
      this.debugMinutes = minutes;
      if (minutes > 0 && counting && ["countdown", "repeat"].includes(this.phase)) effects.push(...this.notify("countdown", wallDate));
    }
    const minute = wallDate.getHours() * 60 + wallDate.getMinutes();
    const bucket = `${wallDate.getFullYear()}-${wallDate.getMonth()}-${wallDate.getDate()}-${minute}`;
    if (minute % this.speech.intervalMinutes === 0 && bucket !== this.speechBucket && wallDate.getSeconds() < 2 &&
      scheduleKey(wallDate, this.speech.schedule) && !["signal", "paused", "expired"].includes(this.phase) &&
      this.canAnnounceClock(context) && !effects.some(effect => effect.type === "pause" || effect.type === "speech")) {
      this.speechBucket = bucket;
      effects.push(...this.notify("clock", wallDate));
    }
    this.waitingFor = this.waitReason(context);
    return effects;
  }
}

export function savedTimelineMarkers(value?: Record<string, SleepTimelineMarker[]> | null) {
  const markers: Record<string, SleepTimelineMarker[]> = Object.create(null);
  if (!value || typeof value !== "object") return markers;
  for (const mediaId of Object.keys(value)) {
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(mediaId) || !Array.isArray(value[mediaId])) continue;
    markers[mediaId] = value[mediaId].filter(marker => marker && /^e-[a-z0-9-]+$/.test(marker.id) && ["pause", "rewind", "signal", "sleep", "bookmark"].includes(marker.kind) && Number.isFinite(marker.time) && marker.time >= 0 && Number.isSafeInteger(marker.createdAt) && marker.createdAt >= 0 && (marker.from === undefined || (Number.isFinite(marker.from) && marker.from >= 0)) && (marker.label === undefined || (typeof marker.label === "string" && marker.label.length <= 160)));
  }
  return markers;
}

export function savedSleepMarkers(value?: Record<string, SleepMarker> | null) {
  const markers: Record<string, SleepMarker> = Object.create(null);
  if (!value || typeof value !== "object") return markers;
  for (const mediaId of Object.keys(value)) {
    const marker = value[mediaId];
    if (/^[a-zA-Z0-9_-]{1,128}$/.test(mediaId) && marker && marker.mediaId === mediaId && Number.isFinite(marker.time) && marker.time >= 0 && (marker.pausedAt === null || (Number.isFinite(marker.pausedAt) && marker.pausedAt >= 0)) && (marker.resumePending === undefined || typeof marker.resumePending === "boolean")) markers[mediaId] = marker;
  }
  return markers;
}
