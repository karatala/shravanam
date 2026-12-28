import { lstat, readdir, statfs } from "node:fs/promises";
import { join } from "node:path";

/** The part of each folder of the profile, with the names of ../src/storage-usage.ts. Other entries are "other". @type {Record<string, import("../src/storage-usage.ts").StoragePart>} */
const folders = { covers: "covers", subs: "subtitles", downloads: "downloads", "media-cache": "cache", "transcription-cache": "cache", media: "copies", models: "models", webview: "browser", "source-browser": "browser" };
const maxEntries = 200000;

/** The size of a file or of all files in a folder. Links are not followed, and an entry that cannot be read counts as zero. @param {string} path @param {{ left: number }} budget @returns {Promise<number>} */
async function size(path, budget) {
  if (--budget.left < 0) return 0;
  try {
    const facts = await lstat(path);
    if (facts.isFile()) return facts.size;
    if (!facts.isDirectory()) return 0;
    let total = 0;
    for (const name of await readdir(path)) total += await size(join(path, name), budget);
    return total;
  } catch { return 0; }
}

/** Sizes of the application data in the profile folder and the free space of its disk, for Settings, Storage. It reads only sizes, never contents. @param {string} profile @returns {Promise<import("../src/storage-usage.ts").StorageUsage>} */
export async function storageUsage(profile) {
  /** @type {Partial<Record<import("../src/storage-usage.ts").StoragePart, number>>} */
  const parts = {};
  const budget = { left: maxEntries };
  for (const name of await readdir(profile)) {
    const part = name.startsWith("shravanam.db") ? "database" : folders[name] ?? "other";
    parts[part] = (parts[part] ?? 0) + await size(join(profile, name), budget);
  }
  try { const facts = await statfs(profile); return { parts, freeBytes: facts.bavail * facts.bsize }; }
  catch { return { parts }; }
}
