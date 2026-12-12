import type { DownloadAvailability } from "./offline-downloads";

// Private interface storage for the last confirmed Player presentation. A restart shows it
// while the library and offline index load; confirmed values always replace it.
type KeyStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const coverKey = "shravanam.player.cover";
const downloadKey = "shravanam.player.download";
const maxCoverLength = 256 * 1024;

function read(storage: KeyStorage, key: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(storage.getItem(key) ?? "null");
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
  } catch { return undefined; }
}
function write(storage: KeyStorage, key: string, value: object | undefined) {
  try { if (value) storage.setItem(key, JSON.stringify(value)); else storage.removeItem(key); }
  catch { /* Startup presentation is optional when storage is full or unavailable. */ }
}

/** A string is the cover, null means the recording had no cover, undefined means unknown. */
export function readCachedCover(storage: KeyStorage, id: string | null | undefined): string | null | undefined {
  const saved = id ? read(storage, coverKey) : undefined;
  if (!saved || saved.id !== id) return undefined;
  return saved.cover === null ? null : typeof saved.cover === "string" && saved.cover.length <= maxCoverLength ? saved.cover : undefined;
}
export function writeCachedCover(storage: KeyStorage, id: string | null | undefined, cover: string | undefined) {
  if (!id) return;
  write(storage, coverKey, cover && cover.length > maxCoverLength ? undefined : { id, cover: cover ?? null });
}

export function readCachedAvailability(storage: KeyStorage, url: string): "ready" | "none" | undefined {
  const saved = url ? read(storage, downloadKey) : undefined;
  return saved?.url === url && (saved.state === "ready" || saved.state === "none") ? saved.state : undefined;
}
export function writeCachedAvailability(storage: KeyStorage, url: string, state: DownloadAvailability) {
  if (url && (state === "ready" || state === "none")) write(storage, downloadKey, { url, state });
}
