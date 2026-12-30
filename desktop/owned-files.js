import { realpath, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { linkSource } from "./library-links.js";

/**
 * Deletes the cache, the downloads and the files taken from the library folder. Files of the person are not touched.
 * @param {string} profile
 * @param {{ remove(recordingIds: string[]): Promise<unknown> } | null} streamCache
 * @param {((urls: string[]) => Promise<unknown>) | null} removeDownloads
 * @param {{ urls: string[], copies: string[] }} files
 */
export async function removeOwnedFiles(profile, streamCache, removeDownloads, { urls, copies }) {
  await streamCache?.remove(urls.flatMap(url => { const source = linkSource(url); return ["videoId" in source ? source.videoId : source.id]; }));
  const root = join(await realpath(profile), "media");
  for (const path of copies) if (dirname(dirname(path)) === root) await rm(dirname(path), { recursive: true, force: true });
  await removeDownloads?.(urls);
}
