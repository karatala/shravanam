import { timestampChapters, timestampPattern } from "./timestamp-import";
import { parseTime } from "./timed-text";

/**
 * Chapters from the timestamps of a description or a comment, without a button.
 * A text is a chapter list when it has 3 or more timestamps in increasing order inside the recording length.
 * Priority: chapters of the site (the caller does nothing when chapters exist), then the description, then the comment with the most timestamps.
 */
export type ChapterOrigin = { kind: "description" } | { kind: "comment"; id: string };
export type ChapterCandidate = { origin: ChapterOrigin; text: string; entries: { start: number; end: number; title: string }[] };
export const minimumAutoChapters = 3;

/** The timestamps of a text in the order of the text. */
export function orderedTimestamps(source: string) {
  const starts: number[] = [];
  for (const line of source.slice(0, 1_000_000).split(/\r\n?|\n/)) for (const match of line.matchAll(timestampPattern())) {
    try { starts.push(parseTime(match[1])); } catch { /* Not a time, for example 99:99. */ }
  }
  return starts;
}

export function chapterListText(source: string, duration: number) {
  const starts = orderedTimestamps(source);
  if (starts.length < minimumAutoChapters) return false;
  return starts.every((start, idx) => (idx === 0 || start > starts[idx - 1]) && (!(duration > 0) || start < duration));
}

export function chapterCandidate(description: string, comments: readonly { id: string; text: string }[], duration: number): ChapterCandidate | null {
  const entries = (source: string) => timestampChapters([source], duration, []);
  if (chapterListText(description, duration)) return { origin: { kind: "description" }, text: description, entries: entries(description) };
  let best: { id: string; text: string; count: number } | null = null;
  for (const comment of comments) {
    if (!chapterListText(comment.text, duration)) continue;
    const count = orderedTimestamps(comment.text).length;
    if (!best || count > best.count) best = { ...comment, count };
  }
  return best ? { origin: { kind: "comment", id: best.id }, text: best.text, entries: entries(best.text) } : null;
}

const dismissedKey = "shravanam-auto-chapters-dismissed";
type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;
/** Recordings where the person cancelled automatic chapters or hid the suggestion: they are not offered again on this device. */
export function chaptersDismissed(mediaId: string, storage: Storage | undefined = globalThis.localStorage) {
  try { const list: unknown = JSON.parse(storage?.getItem(dismissedKey) ?? "[]"); return Array.isArray(list) && list.includes(mediaId); } catch { return false; }
}
export function dismissChapters(mediaId: string, storage: Storage | undefined = globalThis.localStorage) {
  try {
    const list: unknown = JSON.parse(storage?.getItem(dismissedKey) ?? "[]");
    const next = [...(Array.isArray(list) ? list.filter(item => typeof item === "string" && item !== mediaId) : []), mediaId].slice(-500);
    storage?.setItem(dismissedKey, JSON.stringify(next));
  } catch { /* The choice stays for this run only. */ }
}
