import { notificationPatternSamples } from "./notification-pattern";
import { notificationSoundSamples } from "./notifications";
import { automaticSpeechVoice, defaultSleepSettings, defaultSpeechSettings, normalizedSleepSettings, normalizedSpeechSettings, validSleepSettings, validSpeechSettings, type SleepActivity, type SleepCommand, type SleepEffect, type SleepState, type SpeechVoice } from "./sleep";
import { AdaptiveSleepTimer, badSettings, savedSleepMarkers, savedTimelineMarkers, type SleepContext } from "./sleep-engine";

/** The screen state of the computer. `locked` is undefined while the browser does not tell it; the timer then holds. */
export type ScreenLock = { locked(): boolean | undefined; /** Asks for the permission when it is needed. The browser allows the question only after a press. */ request(): Promise<void>; dispose(): void };
export type SleepSounds = { play(effect: Extract<SleepEffect, { type: "signal-start" | "reset-signal" | "notification-sound" }>, volume: number): void; stop(): void; /** Browsers start sound only after a press. */ prepare(): void; dispose(): void };
/** `failed` gets the message when there is no voice. */
export type SleepVoice = { voices(): SpeechVoice[]; speak(effect: Extract<SleepEffect, { type: "speech" }>, failed: (message: string) => void): void; stop(): void };

type Detector = EventTarget & { screenState: "locked" | "unlocked" | null; start(options: { threshold: number; signal: AbortSignal }): Promise<void> };
type DetectorClass = { new (): Detector; requestPermission(): Promise<"granted" | "denied"> };

/** Only Chromium on a computer tells a page that the screen is locked (Idle Detection). Other browsers have no such fact, so they get no timer (null). */
export function browserScreenLock(): ScreenLock | null {
  const Detection = (globalThis as { IdleDetector?: DetectorClass }).IdleDetector;
  if (!Detection) return null;
  const abort = new AbortController();
  let detector: Detector | null = null;
  async function watch() {
    if (detector) return;
    const next = new Detection!();
    await next.start({ threshold: 60000, signal: abort.signal });
    detector = next;
  }
  void navigator.permissions?.query({ name: "idle-detection" as PermissionName }).then(status => { if (status.state === "granted" && !abort.signal.aborted) return watch(); }).catch(error => console.warn("Cannot read the screen state", error));
  return {
    locked: () => detector?.screenState ? detector.screenState === "locked" : undefined,
    async request() {
      if (detector) return;
      if (await Detection.requestPermission() !== "granted") throw new Error("Cannot start the sleep timer: the browser does not tell this page when the screen is locked. Open the site settings beside the address, allow \"Your device use\", then turn on the timer again. / Не удалось включить таймер сна: браузер не сообщает странице о блокировке экрана. Откройте настройки сайта рядом с адресом, разрешите «Сведения об использовании устройства» и включите таймер снова.");
      await watch();
    },
    dispose() { abort.abort(); },
  };
}

export function browserSleepSounds(): SleepSounds {
  let context: AudioContext | undefined, playing: AudioScheduledSourceNode[] = [];
  function stop() { for (const source of playing.splice(0)) source.stop(); }
  function prepare() { context ??= new AudioContext(); void context.resume().catch(error => console.warn("Cannot start the timer sound", error)); }
  return {
    prepare, stop,
    play(effect, volume) {
      prepare(); stop();
      const audio = context!, level = Math.min(1, Math.max(0, effect.gain * volume)), rate = 8000;
      const samples = effect.pattern ? notificationPatternSamples(effect.pattern, 1, effect.type === "signal-start" ? effect.seconds : 30) : notificationSoundSamples(effect.sound ?? "brown", effect.seconds);
      const buffer = audio.createBuffer(1, samples.length, rate), length = samples.length / rate, fade = Math.min(length / 2, 0.2);
      buffer.getChannelData(0).set(Float32Array.from(samples, value => value / 32768));
      // The timer reset is two short bursts, as on the computer and on the phone.
      const starts = effect.type === "reset-signal" && !effect.pattern ? [0, length + effect.gapSeconds] : [0];
      for (const delay of starts) {
        const source = audio.createBufferSource(), gain = audio.createGain(), start = audio.currentTime + 0.02 + delay;
        source.buffer = buffer;
        gain.gain.setValueAtTime(0, start); gain.gain.linearRampToValueAtTime(level, start + fade); gain.gain.setValueAtTime(level, start + length - fade); gain.gain.linearRampToValueAtTime(0, start + length);
        source.connect(gain).connect(audio.destination); source.start(start); playing.push(source);
      }
    },
    dispose() { stop(); void context?.close(); context = undefined; },
  };
}

/** Speech with the voices of the computer. Voices that send the text to a server of the browser maker are not used. */
export function browserSleepVoice(speech: SpeechSynthesis | undefined = globalThis.speechSynthesis): SleepVoice {
  const local = () => (speech?.getVoices() ?? []).filter(voice => voice.localService);
  // Chromium loads the list of voices after the first request.
  local();
  const voices = () => local().map(voice => ({ id: voice.voiceURI, name: voice.name, language: voice.lang }));
  return {
    voices,
    stop() { speech?.cancel(); },
    speak({ text, voice, language }, failed) {
      const selected = automaticSpeechVoice(voices(), voice, language, navigator.language), own = selected && local().find(item => item.voiceURI === selected.id);
      if (!speech || !own) { failed("No voice for the selected language or English is installed. Install a system voice and try again. / Нет установленного голоса выбранного языка или английского. Установите системный голос и повторите."); return; }
      const phrase = new SpeechSynthesisUtterance(text);
      phrase.voice = own; phrase.lang = own.lang;
      speech.cancel(); speech.speak(phrase);
    },
  };
}

const storageKey = "shravanam.sleep.browser";
type Options = {
  element: Pick<HTMLMediaElement, "currentTime" | "volume" | "paused" | "pause">;
  /** The open recording, or null while it loads. */
  mediaId(): string | null;
  play(): Promise<void>;
  changed(): void;
  storage: Pick<Storage, "getItem" | "setItem">;
  lock: ScreenLock;
  sounds: SleepSounds;
  voice: SleepVoice;
};

/** The sleep timer of the browser player: the shared rules, the screen state of the browser, sounds of the page and voices of the computer. */
export function createBrowserSleep({ element, mediaId, play, changed, storage, lock, sounds, voice }: Options) {
  const timer = load();
  let saved = "", error = "";
  const context = (): SleepContext => ({ mediaId: mediaId(), time: element.currentTime, playing: !!mediaId() && !element.paused, volume: element.volume * 100, available: !!mediaId(), screenLocked: lock.locked() });

  function load() {
    try {
      const value = JSON.parse(storage.getItem(storageKey) ?? "{}"), settings = normalizedSleepSettings(value.settings ?? {}), speech = normalizedSpeechSettings(value.speech ?? {});
      return new AdaptiveSleepTimer(validSleepSettings(settings) ? settings : defaultSleepSettings, validSpeechSettings(speech) ? speech : defaultSpeechSettings, savedSleepMarkers(value.markers), savedTimelineMarkers(value.timeline));
    } catch (problem) { console.warn("Cannot read the timer settings", problem); return new AdaptiveSleepTimer(); }
  }
  function save() {
    const next = JSON.stringify({ settings: timer.settings, speech: timer.speech, markers: timer.markers, timeline: timer.timelineMarkers });
    if (next === saved) return;
    try { storage.setItem(storageKey, next); saved = next; }
    catch (problem) { console.error("Cannot save the timer", problem); error = badSettings().message; }
  }
  async function apply(effects: SleepEffect[]) {
    for (const effect of effects) {
      if (effect.type === "signal-start" || effect.type === "reset-signal" || effect.type === "notification-sound") sounds.play(effect, effect.type === "signal-start" ? element.volume : 1);
      else if (effect.type === "signal-stop" || effect.type === "notification-stop") sounds.stop();
      else if (effect.type === "speech") voice.speak(effect, message => { error = message; });
      else if (effect.type === "speech-stop") voice.stop();
      else if (effect.type === "volume") element.volume = Math.min(1, Math.max(0, effect.value / 100));
      else if (effect.type === "seek") element.currentTime = effect.time;
      else if (effect.type === "pause") element.pause();
      else if (effect.type === "resume") await play();
    }
    save();
  }
  const activity = (kind: SleepActivity, time?: number, from?: number) => apply(timer.command({ type: "activity", kind, ...(time === undefined ? {} : { time }), ...(from === undefined ? {} : { from }) }, context(), performance.now(), new Date()));
  return {
    state: (): SleepState => ({ ...timer.snapshot(), voices: voice.voices(), error }),
    async command(command: SleepCommand) {
      error = "";
      sounds.prepare();
      try {
        if (command.type === "start") await lock.request();
        await apply(timer.command(command, context(), performance.now(), new Date()));
      } catch (problem) { error = problem instanceof Error && problem.message.includes(" / ") ? problem.message : badSettings().message; console.error("Cannot change the sleep timer", problem); }
      changed();
    },
    activity,
    /** The place to continue from after the automatic pause, or null. */
    resumePosition: () => timer.resumePosition(context()),
    async tick() { await apply(timer.tick(context(), performance.now(), new Date())); },
    forget(ids: ReadonlySet<string>) { for (const id of ids) { delete timer.markers[id]; delete timer.timelineMarkers[id]; } save(); },
    dispose() { if (!["idle", "expired"].includes(timer.phase)) element.volume = Math.min(1, Math.max(0, timer.baseVolume / 100)); voice.stop(); sounds.dispose(); lock.dispose(); },
  };
}
export type BrowserSleep = ReturnType<typeof createBrowserSleep>;
