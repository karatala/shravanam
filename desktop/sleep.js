import { defaultSpeechSettings, validSleepSettings, validSpeechSettings, savedSleepPreferences } from "../src/sleep.ts";
import { AdaptiveSleepTimer, badSettings, savedSleepMarkers, savedTimelineMarkers } from "../src/sleep-engine.ts";
import { errorFacts } from "./error-facts.js";
/** @import { SleepContext } from "../src/sleep-engine.ts" */
/** @import { SleepCommand } from "../src/sleep.ts" */
export { AdaptiveSleepTimer, scheduleKey, spokenTime } from "../src/sleep-engine.ts";

export function sleepSignalFilter(/** @type {number} */ seconds, /** @type {number} */ gain, speed = 1, gapSeconds = 0, sound = "brown") {
  const duration = Math.min(30, Math.max(0.1, seconds)) * Math.min(3, Math.max(0.25, speed));
  const amplitude = Math.min(1, Math.max(0, gain));
  const fade = Math.min(0.2 * speed, duration / 2);
  const repeated = gapSeconds > 0 ? `,asplit=2[first][second];[second]adelay=${Math.round((seconds + gapSeconds) * Math.min(3, Math.max(0.25, speed)) * 1000)}:all=1[delayed];[first][delayed]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0` : "";
  const source = sound === "tone" ? `sine=frequency=440:duration=${duration}:sample_rate=48000,volume=${amplitude * 0.28}` : `anoisesrc=color=${sound === "white" ? "white" : "brown"}:amplitude=${amplitude * (sound === "white" ? 0.25 : 1)}:duration=${duration}:sample_rate=48000`;
  const graph = `${source},afade=t=in:d=${fade},afade=t=out:st=${duration - fade}:d=${fade}${repeated}[noise];[in][noise]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[out]`;
  return `@shravanam-sleep:lavfi=graph=%${Buffer.byteLength(graph)}%${graph}`;
}

/**
 * sleep.json also holds the named markers of each recording, so it is a library file.
 * The first delay and the voice are in config.ini, and each new sleep place also goes to the library.
 * @param {ReturnType<typeof import("./library-files.js").createLibraryFiles>} files
 * @param {Pick<import("./library-tables.js").OpenTables, "config" | "addSleep">} tables
 */
export async function createSleepController(files, tables) {
  let error = "";
  /** The file of an earlier run; the checks below find a damaged one. @type {{ settings?: any, speech?: any, markers?: any, timelineMarkers?: any, defaultsVersion?: number }} */
  let saved = {};
  try {
    saved = JSON.parse(await files.read("sleep.json"));
    if (saved.settings && saved.speech) { const { FirstDelayMin, Voice } = tables.config.read().Sleep; saved.settings.firstMinutes = FirstDelayMin; saved.speech.voice = Voice || defaultSpeechSettings.voice; }
    if (!validSleepSettings(saved.settings) || !validSpeechSettings(saved.speech)) throw badSettings();
  } catch (failure) {
    if (errorFacts(failure).code !== "ENOENT") error = "Cannot read timer settings. Save the settings again. / Не удалось прочитать настройки таймера. Сохраните настройки снова.";
    saved = {};
  }
  const markers = savedSleepMarkers(saved.markers);
  const timelineMarkers = savedTimelineMarkers(saved.timelineMarkers);
  const preferences = savedSleepPreferences(saved);
  const timer = new AdaptiveSleepTimer(preferences.settings, preferences.speech, markers, timelineMarkers);
  const markerState = () => JSON.stringify({ markers: timer.markers, timelineMarkers: timer.timelineMarkers });
  let markerSignature = markerState();
  const sleepPlaces = () => Object.entries(timer.timelineMarkers).flatMap(([mediaId, list]) => list.filter(marker => marker.kind === "sleep").map(marker => ({ mediaId, id: marker.id, time: marker.from ?? marker.time })));
  const knownPlaces = new Set(sleepPlaces().map(place => `${place.mediaId}:${place.id}`));
  let savedBasics = "";
  async function save() {
    try {
      const FirstDelayMin = timer.settings.firstMinutes, Voice = timer.speech.voice === defaultSpeechSettings.voice ? "" : timer.speech.voice, basics = JSON.stringify([FirstDelayMin, Voice]);
      if (basics !== savedBasics) { await tables.config.save({ Sleep: { FirstDelayMin, Voice } }); savedBasics = basics; }
      for (const place of sleepPlaces()) { const key = `${place.mediaId}:${place.id}`; if (!knownPlaces.has(key)) { tables.addSleep(place.mediaId, place.time); knownPlaces.add(key); } }
      await files.write("sleep.json", JSON.stringify({ defaultsVersion: 1, settings: timer.settings, speech: timer.speech, markers: timer.markers, timelineMarkers: timer.timelineMarkers }));
    } catch {
      error = "Cannot save timer settings. Check free disk space and folder access, then save again. / Не удалось сохранить настройки таймера. Проверьте свободное место и доступ к папке, затем сохраните снова.";
      throw new Error(error);
    }
    markerSignature = markerState();
    error = "";
  }
  if (!error && (saved.defaultsVersion !== 1 || saved.speech?.onlyWhilePaused === undefined)) { try { await save(); } catch { /* Keep the storage error visible in the timer state. */ } }
  return {
    snapshot() { return { ...timer.snapshot(), error }; },
    async resumePosition(/** @type {SleepContext} */ context, wallNow = Date.now()) {
      const position = timer.resumePosition(context, wallNow);
      if (markerState() !== markerSignature) await save();
      return position;
    },
    async command(/** @type {SleepCommand} */ command, /** @type {SleepContext} */ context, now = performance.now(), wallDate = new Date()) {
      const effects = timer.command(command, context, now, wallDate);
      if (command.type === "configure" || command.type === "notifications" || markerState() !== markerSignature) await save();
      return effects;
    },
    async tick(/** @type {SleepContext} */ context, now = performance.now(), wallDate = new Date()) {
      const effects = timer.tick(context, now, wallDate);
      if (markerState() !== markerSignature) {
        try { await save(); }
        catch { error = "Cannot save the sleep position. Check free disk space and save the settings again. / Не удалось сохранить позицию сна. Проверьте свободное место и сохраните настройки снова."; }
      }
      return effects;
    },
    close() {},
  };
}
