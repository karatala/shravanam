export const localOnlyReminderKey = "shravanam.local-only-reminder";
const pause = 7 * 86400000;

/** Without a selected folder nothing copies the library from the phone, and Android makes no copy either. The reminder comes at the start of the application, not more often than once a week. True: show it now. */
export function localOnlyReminder(folder: { supported: boolean; configured: boolean; prompted: boolean }, now = Date.now(), storage: Pick<Storage, "getItem" | "setItem"> = localStorage): boolean {
  // The first start asks for the folder in its own window.
  if (!folder.supported || folder.configured || !folder.prompted) return false;
  const last = Number(storage.getItem(localOnlyReminderKey) ?? 0);
  if (last <= now && now - last < pause) return false;
  storage.setItem(localOnlyReminderKey, String(now));
  return true;
}
