import { timestampChapters, timestampPattern } from "./timestamp-import";
import { parseTime } from "./timed-text";

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;

/**
 * Chapter search (owner request of 2026-12-29): chapters from the timestamps of the description and of the top comments (pinned, by the channel author, the most liked: the order of the site).
 * It runs on a press of "Auto search" and by itself when a description or comments appear. It only adds: it never changes or removes a chapter, adds no chapter within 5 s of another one and never brings back a start that it added before (the person removed it).
 * The source with the most list lines in increasing time order wins; the other list sources add their starts that are not near a chosen one.
 * A list line has its time at the start or at the end of a short line, so "see 33:25 in the talk" is no chapter. A source is a list with 3 such lines (a manual press: 1 line that starts with its time, or 2 lines).
 */
export type ChapterOrigin = { kind: "description" } | { kind: "comment"; id: string };
export type ChapterSource = { origin: ChapterOrigin; text: string };
export type FoundChapter = { start: number; end: number; title: string };
export const minimumAutoChapters = 3;
/** Chapters closer than this to another chapter are the same chapter. */
export const chapterGapSeconds = 5;
const listLineLength = 160;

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

/** The list lines of a text in the order of the text, with their place of the time: "start" (05:12 Name) or "end" (Name - 05:12). */
export function chapterListLines(source: string, duration: number) {
  const lines: { start: number; title: string; at: "start" | "end" }[] = [];
  for (const raw of source.slice(0, 1_000_000).split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (!line || line.length > listLineLength) continue;
    const matches = [...line.matchAll(timestampPattern())];
    if (matches.length !== 1) continue;
    const match = matches[0]!, before = line.slice(0, match.index).replace(/^\s*\d{1,3}[.)]/, "").replace(/[\s\-–—|:•*.)\]([]+/g, ""), after = line.slice(match.index + match[0].length).replace(/[\s\-–—|:.,;)\]]+/g, "");
    const at = !before ? "start" : !after ? "end" : null;
    if (!at) continue;
    let start: number;
    try { start = parseTime(match[1]); } catch { continue; }
    if (duration > 0 && start >= duration || start >= 7 * 86400) continue;
    const entry = timestampChapters([line], duration, [])[0];
    lines.push({ start, title: entry?.title ?? "", at });
  }
  return lines;
}

/** The longest run of list lines in increasing time order, so one stray line does not spoil a list. */
function increasingLines(lines: ReturnType<typeof chapterListLines>) {
  const best = lines.map(() => 1), previous = lines.map(() => -1);
  for (let idx = 0; idx < lines.length; idx++) for (let earlier = 0; earlier < idx; earlier++) {
    if (lines[earlier]!.start < lines[idx]!.start && best[earlier]! + 1 > best[idx]!) { best[idx] = best[earlier]! + 1; previous[idx] = earlier; }
  }
  let last = best.reduce((top, count, idx) => count > (best[top] ?? 0) ? idx : top, 0);
  const run: typeof lines = [];
  while (last >= 0 && lines[last]) { run.unshift(lines[last]!); last = previous[last]!; }
  return run;
}

const near = (start: number, starts: readonly number[]) => starts.some(time => Math.abs(time - start) < chapterGapSeconds);

/**
 * The chapters to add. existing: the starts of the chapters of the recording; offered: the starts that the search added before. manual: a press of Auto search, which also accepts a short list.
 * origin is the winning source, or null when nothing is new.
 */
export function findChapters(sources: readonly ChapterSource[], duration: number, existing: readonly number[], offered: readonly number[], manual = false): { entries: FoundChapter[]; origin: ChapterOrigin | null } {
  const lists = sources.map(source => ({ origin: source.origin, lines: increasingLines(chapterListLines(source.text, duration)) }))
    .filter(list => list.lines.length >= minimumAutoChapters || manual && (list.lines.length >= 2 || list.lines.length === 1 && list.lines[0]!.at === "start"));
  if (!lists.length) return { entries: [], origin: null };
  // The first source with the most lines wins: the description comes first, then the comments in the order of the site.
  const ordered = [...lists].sort((first, second) => second.lines.length - first.lines.length);
  const chosen: { start: number; title: string }[] = [];
  let origin: ChapterOrigin | null = null;
  for (const list of ordered) for (const line of list.lines) {
    if (near(line.start, existing) || near(line.start, offered) || near(line.start, chosen.map(entry => entry.start))) continue;
    chosen.push({ start: line.start, title: line.title });
    origin ??= list.origin;
  }
  const boundaries = [...new Set([...chosen.map(entry => entry.start), ...existing])].sort((first, second) => first - second);
  const entries = chosen.sort((first, second) => first.start - second.start).map(entry => ({ start: entry.start, end: boundaries.find(time => time > entry.start) ?? Math.max(entry.start, duration || entry.start), title: entry.title }));
  return { entries, origin };
}

const offeredKey = "shravanam-auto-chapters-offered";
/** The starts that the search added for a recording on this device, so a chapter that the person removed does not come back. */
export function offeredChapters(mediaId: string, storage: Storage | undefined = globalThis.localStorage): number[] {
  try { const map: unknown = JSON.parse(storage?.getItem(offeredKey) ?? "{}"); const list = map && typeof map === "object" ? (map as Record<string, unknown>)[mediaId] : undefined; return Array.isArray(list) ? list.filter((value): value is number => Number.isFinite(value)) : []; } catch { return []; }
}
export function rememberOfferedChapters(mediaId: string, starts: readonly number[], storage: Storage | undefined = globalThis.localStorage) {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(offeredKey) ?? "{}");
    const map: Record<string, number[]> = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, number[]> : {};
    const next = { ...Object.fromEntries(Object.entries(map).filter(([key]) => key !== mediaId).slice(-499)), [mediaId]: [...new Set([...offeredChapters(mediaId, storage), ...starts])].slice(-2000) };
    storage?.setItem(offeredKey, JSON.stringify(next));
  } catch { /* The memory stays for this run only. */ }
}
const dismissedKey = "shravanam-auto-chapters-dismissed";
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
