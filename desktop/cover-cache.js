import { mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { coverCacheEviction, coverCacheFolder, coverCacheName } from "../src/cover-cache.ts";
import { fetchYouTubeCover } from "./youtube.js";
/** @import { CoverQuality } from "../src/youtube-library.ts" */

/** Large YouTube covers of this device (src/cover-cache.ts): a file per source and quality under the profile, outside the library. */
export function createCoverCache(/** @type {string} */ profile, { fetchCover = fetchYouTubeCover } = {}) {
  const root = join(profile, coverCacheFolder);
  async function evict() {
    const entries = [];
    for (const name of await readdir(root).catch(() => [])) {
      if (!name.endsWith(".cover")) continue;
      const facts = await stat(join(root, name)).catch(() => null);
      if (facts) entries.push({ name, size: facts.size, used: facts.mtimeMs });
    }
    for (const name of coverCacheEviction(entries)) await rm(join(root, name), { force: true }).catch(() => {});
  }
  return {
    /** The data URL of the cached cover, or a new download of it; null when the quality is normal, the source has no picture or the network fails. */
    async get(/** @type {string} */ videoId, /** @type {CoverQuality} */ quality, /** @type {AbortSignal} */ signal) {
      const name = coverCacheName(videoId, quality);
      if (!name) return null;
      const path = join(root, name);
      try {
        const saved = await readFile(path, "utf8");
        const now = new Date();
        await utimes(path, now, now).catch(() => {});
        return saved;
      } catch { /* Not cached yet. */ }
      const dataUrl = await fetchCover(videoId, signal, fetch, quality);
      if (!dataUrl) return null;
      await mkdir(root, { recursive: true });
      const part = `${path}.part`;
      await writeFile(part, dataUrl);
      await rename(part, path);
      await evict();
      return dataUrl;
    },
  };
}
