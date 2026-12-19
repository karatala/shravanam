import { expect, test } from "bun:test";
import { applySettings, dataFolderError, dataFolderText, synchronizedSettings, watchSettings } from "../src/app-data-folder";
import { mergeProfileLibraries, profileRules } from "../src/data/profile-merge";
import { newAndroidRecords, readAndroidRecords } from "../src/data/android-records";
import { nativeProfileOptions } from "../scripts/native-profile.js";

function storage(values: Record<string, string>): Storage {
  const entries = new Map(Object.entries(values));
  return { get length() { return entries.size; }, key: idx => [...entries.keys()][idx] ?? null, getItem: key => entries.get(key) ?? null, setItem: (key, value) => { entries.set(key, value); }, removeItem: key => { entries.delete(key); }, clear: () => entries.clear() };
}

test("settings go to the folder without logs, covers, downloads and other applications", () => {
  expect(synchronizedSettings(storage({ "shravanam-ui-scale": "150", "shravanam-local-log-v1": "[]", "shravanam.player.cover.a": "x", "shravanam-profile-folder": "content://tree", other: "1" }))).toEqual({ "shravanam-ui-scale": "150" });
});
test("saved settings return and tell when the page must reload", () => {
  const target = storage({ "shravanam-ui-scale": "100", "shravanam-removed-in-folder": "1" });
  expect(applySettings(target, { "shravanam-ui-scale": "150", "shravanam-local-log-v1": "[]", other: "1" })).toBe(true);
  expect(target.getItem("shravanam-ui-scale")).toBe("150");
  expect(target.getItem("shravanam-local-log-v1")).toBeNull();
  expect(target.getItem("other")).toBeNull();
  expect(target.getItem("shravanam-removed-in-folder")).toBeNull();
  expect(applySettings(target, { "shravanam-ui-scale": "150" })).toBe(false);
});
test("each settings change is reported once, device data and equal values are not", () => {
  const values = new Map<string, string>();
  class Memory { getItem(key: string) { return values.get(key) ?? null; } setItem(key: string, value: string) { values.set(key, String(value)); } removeItem(key: string) { values.delete(key); } }
  const local = new Memory() as unknown as Storage, session = new Memory() as unknown as Storage;
  let changes = 0;
  watchSettings(local, Memory.prototype as unknown as Storage, () => changes++);
  local.setItem("shravanam-ui-scale", "150");
  expect(changes).toBe(1);
  local.setItem("shravanam-ui-scale", "150");
  local.setItem("shravanam-local-log-v1", "[]");
  session.setItem("shravanam-ui-scale", "120");
  expect(changes).toBe(1);
  local.removeItem("shravanam-ui-scale");
  local.removeItem("shravanam-ui-scale");
  expect(changes).toBe(2);
});
test("merging keeps this device name and the positions of both folders", () => {
  const media = (id: string, title: string) => ({ id, kind: "media" as const, updatedAt: 1, value: { title, mediaType: "audio" as const, file: null, sourceId: null } });
  const own = newAndroidRecords("d" + "1".repeat(32)), other = newAndroidRecords("d" + "2".repeat(32));
  own.library = { schemaVersion: 1, records: [media("m-own", "Own")] } as typeof own.library;
  other.library = { schemaVersion: 1, records: [media("m-other", "Other"), { id: "p-other", kind: "progress", updatedAt: 1, value: { mediaId: "m-other", position: 42, duration: 100, completed: false } }] } as typeof other.library;
  other.bindings = { ["a".repeat(64)]: { mediaId: "m-other", progressId: "p-other" } };
  const merged = readAndroidRecords(mergeProfileLibraries(JSON.stringify(own), JSON.stringify(other)));
  expect(merged.deviceId).toBe(own.deviceId);
  expect(merged.library.records.map(record => record.id).sort()).toEqual(["m-other", "m-own", "p-other"]);
  expect(merged.bindings["a".repeat(64)]!.mediaId).toBe("m-other");
  expect(merged.pending?.positions?.["a".repeat(64)]?.position).toBe(42);
  expect(merged.previous?.library.records.map(record => record.id)).toEqual(["m-own"]);
});
test("native and interface transfer rules name the same files", () => {
  expect(nativeProfileOptions.transferRoots.toSorted()).toEqual([...profileRules.keepCurrent!, ...Object.keys(profileRules.merge!)].toSorted());
});
test("folder errors have Russian text and never show an unknown technical message", () => {
  expect(dataFolderText(true, "Pause playback before you change the data folder.")).toContain("Поставьте");
  expect(dataFolderError(false, "java.lang.SecurityException: no grant")).toContain("New changes are kept on this device");
});
