import { readFile, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { validSleepSettings, validSpeechSettings, savedSleepPreferences } from "../src/sleep.ts";
import { AdaptiveSleepTimer, badSettings, savedSleepMarkers, savedTimelineMarkers } from "../src/sleep-engine.ts";
export { AdaptiveSleepTimer, scheduleKey, spokenTime } from "../src/sleep-engine.ts";

export function sleepSignalFilter(seconds, gain, speed = 1, gapSeconds = 0, sound = "brown") {
  const duration = Math.min(30, Math.max(0.1, seconds)) * Math.min(3, Math.max(0.25, speed));
  const amplitude = Math.min(1, Math.max(0, gain));
  const fade = Math.min(0.2 * speed, duration / 2);
  const repeated = gapSeconds > 0 ? `,asplit=2[first][second];[second]adelay=${Math.round((seconds + gapSeconds) * Math.min(3, Math.max(0.25, speed)) * 1000)}:all=1[delayed];[first][delayed]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0` : "";
  const source = sound === "tone" ? `sine=frequency=440:duration=${duration}:sample_rate=48000,volume=${amplitude * 0.28}` : `anoisesrc=color=${sound === "white" ? "white" : "brown"}:amplitude=${amplitude * (sound === "white" ? 0.25 : 1)}:duration=${duration}:sample_rate=48000`;
  const graph = `${source},afade=t=in:d=${fade},afade=t=out:st=${duration - fade}:d=${fade}${repeated}[noise];[in][noise]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[out]`;
  return `@shravanam-sleep:lavfi=graph=%${Buffer.byteLength(graph)}%${graph}`;
}

export async function createSleepController(profile) {
  const path = join(profile, "sleep.json");
  let error = "";
  let saved = {};
  try {
    saved = JSON.parse(await readFile(path, "utf8"));
    if (!validSleepSettings(saved.settings) || !validSpeechSettings(saved.speech)) throw badSettings();
  } catch (failure) {
    if (failure.code !== "ENOENT") error = "Cannot read timer settings. Save the settings again. / Не удалось прочитать настройки таймера. Сохраните настройки снова.";
    saved = {};
  }
  const markers = savedSleepMarkers(saved.markers);
  const timelineMarkers = savedTimelineMarkers(saved.timelineMarkers);
  const preferences = savedSleepPreferences(saved);
  const timer = new AdaptiveSleepTimer(preferences.settings, preferences.speech, markers, timelineMarkers);
  const markerState = () => JSON.stringify({ markers: timer.markers, timelineMarkers: timer.timelineMarkers });
  let markerSignature = markerState();
  async function save() {
    try {
      await writeFile(`${path}.pending`, JSON.stringify({ defaultsVersion: 1, settings: timer.settings, speech: timer.speech, markers: timer.markers, timelineMarkers: timer.timelineMarkers }), { mode: 0o600 });
      await rename(`${path}.pending`, path);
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
    async resumePosition(context, wallNow = Date.now()) {
      const position = timer.resumePosition(context, wallNow);
      if (markerState() !== markerSignature) await save();
      return position;
    },
    async command(command, context, now = performance.now(), wallDate = new Date()) {
      const effects = timer.command(command, context, now, wallDate);
      if (command.type === "configure" || command.type === "notifications" || markerState() !== markerSignature) await save();
      return effects;
    },
    async tick(context, now = performance.now(), wallDate = new Date()) {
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
