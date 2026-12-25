/** Rules of STORAGE_PLAN.md section 6 for files and recordings that the application removes by itself. */
/** A downloaded file in Trash. */
export type TrashedFile = { id: string; url: string; name: string; trashedAt: number; audioOnly: boolean; bytes?: number };
export type FileAction = "trash" | "restore" | "purge";

export const maxKeepDays = 3650;
export const validKeepDays = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= maxKeepDays;

/** True when `time` (milliseconds) is more than `days` ago. 0 days: never. */
export const keptLongEnough = (time: number, days: number, now: number) => days > 0 && now - time > days * 86_400_000;

/** `used`: the last use in milliseconds. `busy`: it plays or fills now, so it stays. */
export type CachedFile = { bytes: number; used: number; busy: boolean };
/** Cached files to delete now: the ones that were not used for `keepDays`, then the least recently used ones until the rest is within the limit. */
export function expiredCache<File extends CachedFile>(files: readonly File[], { keepDays, limitBytes, now }: { keepDays: number; limitBytes: number; now: number }): File[] {
  const old = files.filter(file => !file.busy && keptLongEnough(file.used, keepDays, now)), rest = files.filter(file => !old.includes(file));
  let bytes = rest.reduce((sum, file) => sum + file.bytes, 0);
  for (const file of rest.filter(item => !item.busy).sort((first, second) => first.used - second.used)) {
    if (bytes <= limitBytes) break;
    old.push(file);
    bytes -= file.bytes;
  }
  return old;
}
