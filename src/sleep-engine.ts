import { defaultSleepSettings, defaultSpeechSettings, validSleepSettings, validSpeechSettings, validSleepCommand, type SleepCommand, type SleepEffect, type SleepMarker, type SleepPhase, type SleepSettings, type SleepState, type SpeechSettings, type TimeWindow } from "./sleep";

export type SleepContext = { mediaId: string | null; time: number; playing: boolean; volume: number; available?: boolean };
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

  constructor(settings = defaultSleepSettings, speech = defaultSpeechSettings, markers: Record<string, SleepMarker> = {}) {
    this.settings = clone(settings);
    this.speech = clone(speech);
    this.markers = clone(markers);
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
    return { settings: clone(this.settings), speech: clone(this.speech), phase: this.phase, remainingSeconds: Math.max(0, this.remainingSeconds), repeatsDone: this.repeatsDone, mediaId: this.mediaId, marker: this.mediaId ? clone(this.markers[this.mediaId] ?? null) : null, voices: [], error: "" };
  }
  configure(settings: SleepSettings, speech: SpeechSettings) {
    if (!validSleepSettings(settings) || !validSpeechSettings(speech)) throw badSettings();
    this.settings = clone(settings);
    this.speech = clone(speech);
    this.speechBucket = null;
  }
  start(context: SleepContext, now = Date.now()) {
    if (!context.mediaId) throw new Error("Cannot start the sleep timer. Open an audio or video file first. / Не удалось включить таймер сна. Сначала откройте аудио или видео.");
    const effects: SleepEffect[] = this.signalActive ? [{ type: "signal-stop" }] : [];
    this.phase = "countdown";
    this.remainingSeconds = this.settings.firstMinutes * 60;
    this.repeatsDone = 0;
    this.mediaId = context.mediaId;
    this.baseVolume = volumeValue(context.volume);
    this.lastVolume = this.baseVolume;
    this.lastNow = now;
    this.lastPlaying = context.playing;
    this.signalActive = false;
    return effects;
  }
  stop(context: SleepContext) {
    const effects: SleepEffect[] = [{ type: "signal-stop" }, { type: "speech-stop" }];
    if (!["idle", "expired"].includes(this.phase)) effects.push({ type: "volume", value: this.baseVolume });
    this.phase = "idle";
    this.remainingSeconds = 0;
    this.signalActive = false;
    this.lastVolume = context.volume;
    return effects;
  }
  respond(context: SleepContext, now = Date.now()) {
    if (["idle", "expired"].includes(this.phase)) return [];
    const resume = this.phase === "paused";
    const baseVolume = this.baseVolume;
    const effects: SleepEffect[] = this.start({ ...context, volume: baseVolume }, now);
    effects.push({ type: "volume", value: baseVolume });
    if (resume) effects.push({ type: "resume" });
    return effects;
  }
  command(command: SleepCommand, context: SleepContext, now: number, wallDate: Date): SleepEffect[] {
    if (!validSleepCommand(command)) throw badSettings();
    switch (command.type) {
      case "configure": this.configure(command.settings, command.speech); return [];
      case "start": return this.start(context, now);
      case "stop": this.scheduleStarted = scheduleKey(wallDate, this.settings.schedule); return this.stop(context);
      case "respond": return this.respond(context, now);
      case "test-voice": return [{ type: "speech", text: spokenTime(wallDate, this.speech), voice: this.speech.voice }];
      case "voices": return [];
    }
  }
  tick(context: SleepContext, now = Date.now(), wallDate = new Date()) {
    const effects: SleepEffect[] = [];
    let elapsed = this.lastNow === null ? 0 : Math.max(0, (now - this.lastNow) / 1000);
    const wasPlaying = this.lastPlaying;
    const wallElapsed = this.lastWall === null ? 0 : Math.max(0, (wallDate.getTime() - this.lastWall) / 1000);
    const volume = volumeValue(context.volume);
    this.lastNow = now;
    this.lastWall = wallDate.getTime();
    this.lastPlaying = context.playing;
    if (context.mediaId !== this.mediaId) {
      this.seenPlaying = false;
      effects.push({ type: "speech-stop" });
      if (!["idle", "expired"].includes(this.phase) && context.mediaId) {
        const baseVolume = this.baseVolume;
        effects.push(...this.start({ ...context, volume: baseVolume }, now), { type: "volume", value: baseVolume });
      }
      else if (!context.mediaId) { this.phase = "idle"; this.remainingSeconds = 0; this.signalActive = false; this.mediaId = null; effects.push({ type: "signal-stop" }); }
      else this.mediaId = context.mediaId;
      elapsed = 0;
    }
    if (context.playing) this.seenPlaying = true;
    const window = scheduleKey(wallDate, this.settings.schedule);
    if (this.phase === "idle" && this.settings.schedule.enabled && window && window !== this.scheduleStarted && context.playing && context.mediaId) {
      this.scheduleStarted = window;
      effects.push(...this.start(context, now));
    }
    if (!["idle", "expired"].includes(this.phase) && volume > this.lastVolume + 0.5 && !effects.some(effect => effect.type === "volume")) { effects.push(...this.respond(context, now)); elapsed = 0; }
    this.lastVolume = volume;
    for (const effect of effects) if (effect.type === "volume") this.lastVolume = effect.value;
    if (["paused", "expired"].includes(this.phase) && context.playing && !wasPlaying) {
      const baseVolume = this.baseVolume;
      effects.push(...this.start({ ...context, volume: baseVolume }, now), { type: "volume", value: baseVolume });
      this.lastVolume = baseVolume;
    }
    if (this.phase === "paused") {
      this.remainingSeconds -= Math.max(elapsed, wallElapsed);
      if (this.remainingSeconds <= 0) { this.phase = "expired"; this.remainingSeconds = 0; }
    } else if (context.playing && wasPlaying && context.mediaId && !["idle", "expired"].includes(this.phase)) {
      this.remainingSeconds -= Math.min(2, elapsed);
      if (this.remainingSeconds <= 0) {
        if (this.phase === "signal") {
          effects.push({ type: "signal-stop" });
          this.signalActive = false;
          if (this.repeatsDone >= this.settings.repeats) {
            this.phase = "paused";
            this.remainingSeconds = this.settings.responseMinutes * 60;
            this.markers[context.mediaId] = { ...this.markers[context.mediaId], mediaId: context.mediaId, pausedAt: context.time };
            effects.push({ type: "speech-stop" }, { type: "pause" });
          } else { this.phase = "repeat"; this.remainingSeconds = this.settings.repeatMinutes * 60; }
        } else {
          if (this.phase === "repeat") {
            this.repeatsDone++;
            this.lastVolume = volume * (1 - this.settings.reductionPercent / 100);
            effects.push({ type: "volume", value: this.lastVolume });
          } else this.markers[context.mediaId] = { mediaId: context.mediaId, time: context.time, pausedAt: null };
          this.phase = "signal";
          this.remainingSeconds = this.settings.signalSeconds;
          this.signalActive = true;
          effects.push({ type: "speech-stop" }, { type: "signal-start", seconds: this.remainingSeconds, gain: this.settings.signalGain });
        }
      } else if (this.phase === "signal" && !this.signalActive) {
        this.signalActive = true;
        effects.push({ type: "signal-start", seconds: this.remainingSeconds, gain: this.settings.signalGain });
      }
    }
    if (!context.playing && this.signalActive) { this.signalActive = false; effects.push({ type: "signal-stop" }); }
    if (!context.playing && wasPlaying && !this.speech.whilePaused) effects.push({ type: "speech-stop" });
    const minute = wallDate.getHours() * 60 + wallDate.getMinutes();
    const bucket = `${wallDate.getFullYear()}-${wallDate.getMonth()}-${wallDate.getDate()}-${minute}`;
    if (minute % this.speech.intervalMinutes === 0 && bucket !== this.speechBucket) {
      this.speechBucket = bucket;
      if (this.speech.enabled && context.mediaId && context.available !== false && wallDate.getSeconds() < 2 && scheduleKey(wallDate, this.speech.schedule) && (context.playing || (this.speech.whilePaused && this.seenPlaying)) && !["signal", "paused", "expired"].includes(this.phase) && !effects.some(effect => effect.type === "pause")) effects.push({ type: "speech", text: spokenTime(wallDate, this.speech), voice: this.speech.voice });
    }
    return effects;
  }
}

export function savedSleepMarkers(value?: Record<string, SleepMarker> | null) {
  const markers: Record<string, SleepMarker> = Object.create(null);
  if (!value || typeof value !== "object") return markers;
  for (const mediaId of Object.keys(value)) {
    const marker = value[mediaId];
    if (/^[a-zA-Z0-9_-]{1,128}$/.test(mediaId) && marker && marker.mediaId === mediaId && Number.isFinite(marker.time) && marker.time >= 0 && (marker.pausedAt === null || (Number.isFinite(marker.pausedAt) && marker.pausedAt >= 0))) markers[mediaId] = marker;
  }
  return markers;
}
