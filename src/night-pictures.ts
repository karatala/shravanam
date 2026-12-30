import { readable, writable, type Readable } from "svelte/store";
import { validTimeWindow, type TimeWindow } from "./sleep";
import { scheduleKey } from "./sleep-engine";

/**
 * "Hide pictures and covers at night" (owner request of 2026-12-30): a device setting in Settings, Appearance with its own time and days, off by default.
 * The value is a TimeWindow: enabled is the switch, start and end the night (it can go over midnight) and days the days on which a night starts.
 * The key starts with "shravanam", so config.ini keeps it like the other interface settings (app-data-folder.ts).
 */
export type NightPictures = TimeWindow;
export const nightPicturesKey = "shravanam-night-pictures";
export const defaultNightPictures: NightPictures = { enabled: false, start: "22:00", end: "07:00", days: [0, 1, 2, 3, 4, 5, 6] };

export function readNightPictures(storage: Pick<Storage, "getItem">): NightPictures {
  try { const value: unknown = JSON.parse(storage.getItem(nightPicturesKey) ?? "null"); return validTimeWindow(value) ? { ...value, days: [...value.days] } : { ...defaultNightPictures }; }
  catch { return { ...defaultNightPictures }; }
}
/** True when the setting is on and the time is inside a night that started on one of the chosen days. */
export function picturesHidden(settings: NightPictures, date: Date): boolean {
  return settings.enabled && scheduleKey(date, settings) !== null;
}

function initial(): NightPictures { try { return readNightPictures(localStorage); } catch { return { ...defaultNightPictures }; } }
export const nightPictures = writable<NightPictures>(initial());
export function setNightPictures(value: NightPictures): boolean {
  if (!validTimeWindow(value)) return false;
  nightPictures.set(value);
  try { localStorage.setItem(nightPicturesKey, JSON.stringify(value)); } catch { /* Keep the setting for this session. */ }
  return true;
}

/** The example page can show the night at once: /?demo=app&night=1. */
const forcedNight = () => typeof location !== "undefined" && new URLSearchParams(location.search).get("demo") === "app" && new URLSearchParams(location.search).get("night") === "1";
/** True while pictures are hidden. It follows the setting at once and the clock once a minute, so the change between night and day needs no restart. */
export const picturesOff: Readable<boolean> = readable(false, set => {
  let settings = { ...defaultNightPictures };
  const update = () => set(forcedNight() || picturesHidden(settings, new Date()));
  const stop = nightPictures.subscribe(value => { settings = value; update(); });
  const timer = setInterval(update, 60000);
  return () => { stop(); clearInterval(timer); };
});
