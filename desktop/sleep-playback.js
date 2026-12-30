import { sleepSignalFilter } from "./sleep.js";
/** @import { SleepActivity, SleepEffect } from "../src/sleep.ts" */

/**
 * Connects the sleep timer with the player: it tells the timer what plays, finds the actions of the person between two samples, and runs the effects of the timer (speech, sounds, volume, pause and seek).
 * The host gives getters, so each step uses the present values. `error` is the last text for the person.
 * @param {{ player: any, sleep: any, speech: any, notificationAudio: any, history: any, library: any, readonly currentId: string | null, readonly playlist: any, readonly abLoop: { start: number, end?: number } | null, readonly sampling: boolean, screenLocked: () => boolean | undefined, setAutoplay: (value: boolean) => void, saveSettings: () => Promise<unknown> }} host
 */
export function createSleepPlayback(host) {
  const { player, sleep, speech, notificationAudio, history, library } = host;
  let sleepError = "";
  /** @type {{ mediaId: string | null, time: number, available: boolean, playing: boolean, volume: number, now: number, speed: number } | null} */
  let sleepSample = null;
  const sleepContext = () => ({ mediaId: library.binding(host.currentId)?.mediaId ?? null, time: player.state.time, available: Boolean(host.currentId && player.loaded && !player.state.loading), playing: Boolean(host.currentId && player.loaded && !player.state.paused && !player.state.loading), volume: player.state.volume ?? 100, playlistQueue: host.playlist, playlistQueueSupported: true, screenLocked: host.screenLocked() });
  function rememberSleepSample() {
    const context = sleepContext();
    sleepSample = context.available && !player.ended ? { ...context, now: performance.now(), speed: player.state.speed } : null;
  }
  /** @param {SleepActivity} kind @param {number} [time] @param {number} [from] */
  async function sleepActivity(kind, time, from) {
    await applySleepEffects(await sleep.command({ type: "activity", kind, ...(time === undefined ? {} : { time }), ...(from === undefined ? {} : { from }) }, sleepContext()));
  }
  async function observeSleepActivity() {
    const previous = sleepSample;
    const context = sleepContext();
    rememberSleepSample();
    if (host.sampling) return;
    if (!previous || !context.available || player.ended || previous.mediaId !== context.mediaId) return;
    const elapsed = Math.max(0, (performance.now() - previous.now) / 1000);
    // The automatic jump from B to A is not a rewind by the person.
    const played = elapsed * Math.max(1, previous.speed) + 1;
    const abLoop = host.abLoop, looped = abLoop?.end !== undefined && previous.time < abLoop.end + 0.25 && previous.time + played >= abLoop.end && context.time >= abLoop.start - 0.5 && context.time <= abLoop.start + played;
    if (looped) { /* Only other activity counts. */ }
    else if (context.time < previous.time - 0.25) await sleepActivity("rewind", context.time, previous.time);
    else if (context.time - previous.time > elapsed * Math.max(1, previous.speed) + 1) await sleepActivity("seek", context.time, previous.time);
    if (previous.playing && !context.playing) await sleepActivity("pause", context.time);
    else if (!previous.playing && context.playing) {
      const position = await sleep.resumePosition({ ...context, time: Math.abs(context.time - previous.time) <= elapsed * Math.max(1, previous.speed) + 1 ? previous.time : context.time });
      if (position !== null) { history.reset(); await player.request(["seek", position, "absolute+exact"]); player.state.time = position; rememberSleepSample(); }
      await sleepActivity("button", player.state.time);
    }
    if (Math.abs(context.volume - previous.volume) > 0.5) await sleepActivity("volume", context.time);
  }
  async function applySleepEffects(/** @type {SleepEffect[]} */ effects) {
    for (const effect of effects) {
      if (effect.type === "speech-stop") speech.stop();
      else if (effect.type === "notification-stop") notificationAudio.stop();
      else if (effect.type === "speech") void speech.speak(effect).catch((/** @type {Error} */ error) => { sleepError = error.message; });
      else if ((effect.type === "notification-sound" || effect.type === "reset-signal" || effect.type === "signal-start") && effect.pattern) void notificationAudio.play({ ...effect, gain: effect.type === "signal-start" ? effect.gain * (player.state.volume ?? 100) / 100 : effect.gain }).catch((/** @type {Error} */ error) => { sleepError = error.message; });
      else if (effect.type === "notification-sound") void notificationAudio.play(effect).catch((/** @type {Error} */ error) => { sleepError = error.message; });
      else if (effect.type === "reset-signal" && (effect.independent || player.state.paused || !player.loaded)) void notificationAudio.play(effect).catch((/** @type {Error} */ error) => { sleepError = error.message; });
      else if ((effect.type === "signal-start" || (effect.type === "reset-signal" && !player.state.paused)) && player.loaded) {
        try {
          try { await player.request(["af", "remove", "@shravanam-sleep"]); } catch { /* A previous short signal may already be absent. */ }
          await player.request(["af", "add", sleepSignalFilter(effect.seconds, effect.gain, player.state.speed, effect.type === "reset-signal" ? effect.gapSeconds : 0, effect.sound)]);
        }
        catch { sleepError = "Cannot play the sleep signal. Update mpv or IINA, or disable the timer. / Не удалось воспроизвести сигнал сна. Обновите mpv или IINA либо выключите таймер."; await applySleepEffects(await sleep.command({ type: "stop" }, sleepContext())); }
      } else if (effect.type === "signal-stop") { notificationAudio.stop(); if (player.loaded) { try { await player.request(["af", "remove", "@shravanam-sleep"]); } catch { /* The labelled filter may already be absent. */ } } }
      else if (effect.type === "volume" && player.loaded) { await player.request(["set_property", "volume", effect.value]); player.state.volume = effect.value; }
      else if (effect.type === "seek" && player.loaded) { history.reset(); await player.request(["seek", effect.time, "absolute+exact"]); player.state.time = effect.time; }
      else if ((effect.type === "pause" || effect.type === "resume") && player.loaded) { host.setAutoplay(effect.type === "resume"); await player.request(["set_property", "pause", effect.type === "pause"]); player.state.paused = effect.type === "pause"; await host.saveSettings(); }
    }
    if (sleepSample) for (const effect of effects) {
      if (effect.type === "seek") sleepSample.time = effect.time;
      if (effect.type === "volume") sleepSample.volume = effect.value;
      if (effect.type === "pause" || effect.type === "resume") sleepSample.playing = effect.type === "resume";
    }
  }
  return { sleepContext, rememberSleepSample, sleepActivity, observeSleepActivity, applySleepEffects, get error() { return sleepError; }, set error(value) { sleepError = value; } };
}
