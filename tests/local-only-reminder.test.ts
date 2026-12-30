import { expect, test } from "bun:test";
import { withoutAndroidBackup } from "../scripts/android-manifest.js";
import { localOnlyReminder } from "../src/local-only-reminder";
import { memoryLocalStorage } from "./browser-storage";

const day = 86400000, folder = { supported: true, configured: false, prompted: true };

test("the reminder comes once a week and only while no folder is selected", () => {
  const storage = memoryLocalStorage({}), start = 100 * day;
  expect(localOnlyReminder({ ...folder, prompted: false }, start, storage)).toBe(false);
  expect(localOnlyReminder({ ...folder, configured: true }, start, storage)).toBe(false);
  expect(localOnlyReminder(folder, start, storage)).toBe(true);
  expect(localOnlyReminder(folder, start + 6 * day, storage)).toBe(false);
  expect(localOnlyReminder(folder, start + 7 * day, storage)).toBe(true);
  // A clock that was wrong before does not hide the reminder.
  expect(localOnlyReminder(folder, start, storage)).toBe(true);
});

test("the Android manifest turns the system backup off one time and refuses an unknown template", () => {
  const manifest = '<application\n        android:allowBackup="true"\n        android:label="x">';
  const changed = withoutAndroidBackup(manifest);
  expect(changed).toContain('android:allowBackup="false"');
  expect(withoutAndroidBackup(changed)).toBe(changed);
  expect(() => withoutAndroidBackup("<application>")).toThrow("allowBackup");
});
