import { writable } from "svelte/store";

/** The tabs of recording details under the Player (owner choice of 2026-12-27), in their order. */
export const detailsTabIds = ["description", "chapters", "comments", "subtitles", "bookmarks", "notes", "queue"] as const;
export type DetailsTab = typeof detailsTabIds[number];
/** One tab that this Player can show; count is undefined where nothing is counted (a description has text or not). */
export type DetailsOption = { value: DetailsTab; count?: number; empty: boolean };

const key = "shravanam-details-tab";
const isTab = (value: unknown): value is DetailsTab => typeof value === "string" && (detailsTabIds as readonly string[]).includes(value);
function initialValue(): DetailsTab { try { const saved = localStorage.getItem(key); return isTab(saved) ? saved : "chapters"; } catch { return "chapters"; } }
/** The last tab that the person chose on this device. */
export const savedDetailsTab = writable<DetailsTab>(initialValue());
export function saveDetailsTab(value: DetailsTab) {
  savedDetailsTab.set(value);
  try { localStorage.setItem(key, value); } catch { /* Keep the choice for this session. */ }
}

/** The tab that opens for a recording: the last chosen one, or the first tab with content when that one is empty or not available here. */
export function chooseDetailsTab(saved: DetailsTab, options: readonly DetailsOption[]): DetailsTab | undefined {
  const chosen = options.find(option => option.value === saved);
  if (chosen && !chosen.empty) return saved;
  return options.find(option => !option.empty)?.value ?? chosen?.value ?? options[0]?.value;
}

/** The short count of a tab: nothing for an empty tab or a tab without a count, "99+" above 99. */
export function detailsCountText(count: number | undefined) { return !count ? "" : count > 99 ? "99+" : String(count); }

export const detailsTabNames: Record<DetailsTab, [string, string]> = {
  description: ["Description", "Описание"], chapters: ["Chapters", "Главы"], comments: ["Comments", "Комментарии"], subtitles: ["Subtitles", "Субтитры"],
  bookmarks: ["Bookmarks", "Закладки"], notes: ["Notes", "Заметки"], queue: ["Queue", "Очередь"],
};
export const detailsTabIcons = { description: "description", chapters: "chapter", comments: "comment", subtitles: "subtitles", bookmarks: "bookmark", notes: "note", queue: "playlist" } as const;

/** Splits a description or a comment into plain text, web links and times such as 1:02:03 that seek. */
export type LinkedPart = { kind: "text"; text: string } | { kind: "link"; text: string; url: string } | { kind: "time"; text: string; time: number };
const linkedPattern = /(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]])|(?<![\d:])((?:\d{1,2}:)?\d{1,2}:\d{2})(?![\d:])/g;
export function linkedParts(value: string, duration = Infinity): LinkedPart[] {
  const parts: LinkedPart[] = [];
  let last = 0;
  for (const match of value.matchAll(linkedPattern)) {
    const at = match.index ?? 0;
    let part: LinkedPart | null = null;
    if (match[1]) part = { kind: "link", text: match[1], url: match[1] };
    else if (match[2]) {
      const units = match[2].split(":").map(Number);
      const time = units.reduce((total, unit) => total * 60 + unit, 0);
      if (units.slice(1).every(unit => unit < 60) && time <= duration) part = { kind: "time", text: match[2], time };
    }
    if (!part) continue;
    if (at > last) parts.push({ kind: "text", text: value.slice(last, at) });
    parts.push(part);
    last = at + match[0].length;
  }
  if (last < value.length) parts.push({ kind: "text", text: value.slice(last) });
  return parts;
}

/** The marker kinds that the Bookmarks tab shows: only bookmarks at first, so the list matches the count of the tab; the filter of the person is kept on this device. */
const markerKinds = ["bookmark", "ab", "sleep", "signal", "pause", "rewind"] as const;
export type BookmarkTabKind = typeof markerKinds[number];
const kindsKey = "shravanam-bookmark-filter";
export function readBookmarkKinds(storage: Pick<Storage, "getItem"> | null = globalThis.localStorage ?? null): BookmarkTabKind[] {
  try {
    const value: unknown = JSON.parse(storage?.getItem(kindsKey) ?? "null");
    const kinds = Array.isArray(value) ? markerKinds.filter(kind => value.includes(kind)) : [];
    return kinds.length ? kinds : ["bookmark"];
  } catch { return ["bookmark"]; }
}
export function saveBookmarkKinds(kinds: readonly string[], storage: Pick<Storage, "setItem" | "removeItem"> | null = globalThis.localStorage ?? null) {
  const valid = markerKinds.filter(kind => kinds.includes(kind));
  try { if (!valid.length || valid.length === 1 && valid[0] === "bookmark") storage?.removeItem(kindsKey); else storage?.setItem(kindsKey, JSON.stringify(valid)); } catch { /* Keep the choice for this session. */ }
  return valid.length ? valid : ["bookmark" as const];
}
