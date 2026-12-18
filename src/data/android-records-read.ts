import { readAndroidRecords, type AndroidRecords } from "./android-records";

/**
 * Reads the saved text for one request. A text equal to the one this window already validated, on its last read or save, is parsed into new objects
 * without the full library validation, which takes most of the time. Any other text, for example after a background save, is validated fully.
 */
export function currentAndroidRecords(text: string, validated: string): AndroidRecords {
  if (validated === "" || text !== validated) return readAndroidRecords(text);
  const store = JSON.parse(text) as AndroidRecords;
  store.omitted ??= {};
  return store;
}