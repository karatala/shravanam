import { expect, test } from "bun:test";
import { applySettings, confirmNotMoved, dataFolderError, dataFolderText, failureFacts, synchronizedSettings, unseenNotMoved, watchSettings } from "../src/app-data-folder";

function storage(values: Record<string, string>): Storage {
  const entries = new Map(Object.entries(values));
  return { get length() { return entries.size; }, key: idx => [...entries.keys()][idx] ?? null, getItem: key => entries.get(key) ?? null, setItem: (key, value) => { entries.set(key, value); }, removeItem: key => { entries.delete(key); }, clear: () => entries.clear() };
}

test("settings are saved without logs, covers, downloads and other applications", () => {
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
test("folder errors have Russian text and never show an unknown technical message", () => {
  expect(dataFolderText(true, "Cannot save your data on this device. Free some space and try again.")).toContain("Освободите");
  const shown = dataFolderError(false, "java.lang.SecurityException: no grant");
  expect(shown).toContain("copy the report");
  expect(shown).not.toContain("access to the folder");
  expect(shown).not.toContain("SecurityException");
  expect(dataFolderError(true, "java.lang.SecurityException: no grant")).toContain("скопируйте отчёт");
});
test("the report gets only the facts that Android made, never other text of an error", () => {
  expect(failureFacts("Cannot open the application data. Facts: org.json.JSONException at ProfileData.convert:160")).toBe("org.json.JSONException at ProfileData.convert:160");
  expect(failureFacts("Error: Cannot open the application data. Facts: java.lang.Exception: Unknown value type")).toBe("java.lang.Exception: Unknown value type");
  const raw = "Value Private Book Title at deviceId of type java.lang.String cannot be converted";
  expect(failureFacts(raw)).toBe(`Unknown error text (${raw.length} characters)`);
  expect(failureFacts(raw)).not.toContain("Private");
});
test("the number of records that did not move is shown until the person confirms it", () => {
  const target = storage({});
  expect(unseenNotMoved(target, 3)).toBe(3);
  confirmNotMoved(target, 3);
  expect(unseenNotMoved(target, 3)).toBe(0);
  expect(unseenNotMoved(target, undefined)).toBe(0);
  expect(synchronizedSettings(target)).toEqual({});
});
