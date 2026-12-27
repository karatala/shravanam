import type { CoverQuality } from "./youtube-library";

/**
 * Large covers (720 and max) are a cache of this device, never library records: the library, archives, exchange and backups keep the 320 px cover.
 * The cache keeps one file (the data URL text) per source and quality and removes the covers that were not opened for the longest time above the limit.
 */
export const coverCacheLimitBytes = 64 * 1024 * 1024;
export const coverCacheFolder = "cover-cache";
export function coverCacheName(videoId: string, quality: CoverQuality) {
  if (!/^[\w-]{11}$/.test(videoId) || quality === "normal") return null;
  return `${videoId}-${quality}.cover`;
}
/** Names to remove so that the rest fits the limit, the least recently used first. */
export function coverCacheEviction(entries: readonly { name: string; size: number; used: number }[], limit = coverCacheLimitBytes) {
  let total = entries.reduce((sum, entry) => sum + entry.size, 0);
  const removed: string[] = [];
  for (const entry of [...entries].sort((first, second) => first.used - second.used)) {
    if (total <= limit) break;
    removed.push(entry.name); total -= entry.size;
  }
  return removed;
}
