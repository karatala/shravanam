import type { ProfileRules } from "@karatala/karatala-ts/app-data-folder";
import { mergeLibraries } from "./archive";
import { readAndroidRecords, type PlayerValues } from "./android-records";
import { ContentHash } from "./content-identity";
import { utf8Bytes } from "./utf8";

function hashText(text: string) { const hash = new ContentHash(); hash.update(utf8Bytes(text)); return hash.digest(); }

/** Adds the library of another data folder to this device. Different edits of one record stay as versions to review. */
export function mergeProfileLibraries(current: string, selected: string): string {
  const own = readAndroidRecords(current), other = readAndroidRecords(selected);
  const library = mergeLibraries(own.library, other.library).library;
  const bindings = { ...own.bindings };
  const positions: PlayerValues["positions"] = {};
  for (const [key, binding] of Object.entries(other.bindings)) {
    if (Object.hasOwn(bindings, key)) continue;
    // Each device writes its own position record.
    bindings[key] = { mediaId: binding.mediaId, progressId: "p-" + hashText(own.deviceId + ":" + binding.mediaId) };
    const progress = library.records.find(record => record.id === binding.progressId);
    if (progress?.kind === "progress") positions[key] = { position: progress.value.position, duration: progress.value.duration, completed: progress.value.completed };
  }
  const pending = Object.keys(positions).length ? { ...own.pending, positions: { ...positions, ...own.pending?.positions } } : own.pending;
  return JSON.stringify({ ...own, library, bindings, pending, omitted: own.omitted, previous: { createdAt: Date.now(), library: own.library } });
}

export const profileRules: ProfileRules = {
  settingPrefix: "shravanam",
  keepCurrent: ["player", "device.json", "webdav.json", "backup.json", "schedule.json"],
  merge: { "library.json": mergeProfileLibraries },
};
