import type { YouTubeComment } from "./youtube-library";

/**
 * Comments of online recordings in the cache of this device (interface storage), never in the library: only comments that the person marks and saves go there.
 * An entry is shown at once, also without network; after a day it is refreshed quietly, after 30 days without use it goes away, and the least used entries go first above the size limit.
 * Automatic requests wait for each other with a pause, and a refused recording is not asked again in this run.
 */
export const commentCacheKeepDays = 30;
export const commentCacheRefreshMs = 24 * 3600_000;
export const commentCacheLimitBytes = 2 * 1024 * 1024;
export const commentRequestGapMs = 15_000;
const storageKey = "shravanam-comment-cache";
const settingKey = "shravanam-comment-autoload";
const dayMs = 24 * 3600_000;

export type CommentCacheEntry = { saved: number; used: number; comments: YouTubeComment[] };
export type CommentCache = Record<string, CommentCacheEntry>;
type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;

const validComment = (value: unknown): value is YouTubeComment => !!value && typeof value === "object" && ["id", "author", "text", "url"].every(key => typeof (value as Record<string, unknown>)[key] === "string");
const validEntry = (value: unknown): value is CommentCacheEntry => !!value && typeof value === "object" && Number.isFinite((value as CommentCacheEntry).saved) && Number.isFinite((value as CommentCacheEntry).used) && Array.isArray((value as CommentCacheEntry).comments) && (value as CommentCacheEntry).comments.every(validComment);

/** Removes entries older than the keep time and then the least used ones until the JSON text fits the limit. */
export function pruneCommentCache(cache: CommentCache, now: number, limitBytes = commentCacheLimitBytes): CommentCache {
  const entries = Object.entries(cache).filter(([, entry]) => now - entry.used < commentCacheKeepDays * dayMs).sort((first, second) => second[1].used - first[1].used);
  while (entries.length && JSON.stringify(Object.fromEntries(entries)).length > limitBytes) entries.pop();
  return Object.fromEntries(entries);
}

export function readCommentCache(storage: Storage | undefined = globalThis.localStorage): CommentCache {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(storageKey) ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([key, entry]) => typeof key === "string" && validEntry(entry)));
  } catch { return {}; }
}

function writeCommentCache(cache: CommentCache, now: number, storage: Storage | undefined) {
  try { storage?.setItem(storageKey, JSON.stringify(pruneCommentCache(cache, now))); } catch { /* A full storage keeps the old cache; comments still load from the site. */ }
}

/** The cached comments of a source and whether they are older than a day. Reading marks the entry as used. */
export function cachedComments(key: string, now = Date.now(), storage: Storage | undefined = globalThis.localStorage): { comments: YouTubeComment[]; stale: boolean } | null {
  const cache = readCommentCache(storage), entry = cache[key];
  if (!entry || now - entry.used >= commentCacheKeepDays * dayMs) return null;
  writeCommentCache({ ...cache, [key]: { ...entry, used: now } }, now, storage);
  return { comments: entry.comments, stale: now - entry.saved >= commentCacheRefreshMs };
}

export function storeComments(key: string, comments: YouTubeComment[], now = Date.now(), storage: Storage | undefined = globalThis.localStorage) {
  writeCommentCache({ ...readCommentCache(storage), [key]: { saved: now, used: now, comments } }, now, storage);
}

/** The Settings switch for automatic loading of comments; on by default. */
export function commentAutoload(storage: Storage | undefined = globalThis.localStorage) {
  try { return storage?.getItem(settingKey) !== "off"; } catch { return true; }
}
export function setCommentAutoload(value: boolean, storage: Storage | undefined = globalThis.localStorage) {
  try { storage?.setItem(settingKey, value ? "on" : "off"); } catch { /* The choice stays for this run only. */ }
}

/** A network the person pays for: the browser reports Save-Data or a cellular connection. */
export function meteredConnection(connection: { saveData?: boolean; type?: string } | undefined = (globalThis.navigator as Navigator & { connection?: { saveData?: boolean; type?: string } } | undefined)?.connection) {
  return !!connection && (connection.saveData === true || connection.type === "cellular");
}

/**
 * One automatic request at a time with a pause between requests. Only the newest waiting source is asked; a refused source is not asked again in this run.
 * `request` returns the comments, `apply` gets them when the request succeeds.
 */
export function createCommentLoader(options: { gapMs?: number; now?: () => number; wait?: (ms: number) => Promise<void> } = {}) {
  const gapMs = options.gapMs ?? commentRequestGapMs, now = options.now ?? Date.now, wait = options.wait ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const refused = new Set<string>();
  let last = -Infinity, running = false;
  let waiting: { key: string; request: () => Promise<YouTubeComment[]>; apply: (comments: YouTubeComment[]) => void } | null = null;
  async function drain() {
    if (running) return;
    running = true;
    try {
      while (waiting) {
        const delay = last + gapMs - now();
        if (delay > 0) { await wait(delay); continue; }
        const job = waiting; waiting = null;
        if (refused.has(job.key)) continue;
        last = now();
        try { job.apply(await job.request()); } catch { refused.add(job.key); }
      }
    } finally { running = false; }
  }
  return {
    load(key: string, request: () => Promise<YouTubeComment[]>, apply: (comments: YouTubeComment[]) => void) {
      if (refused.has(key)) return;
      waiting = { key, request, apply };
      void drain();
    },
    refused: (key: string) => refused.has(key),
  };
}
