import { writable } from "svelte/store";

/**
 * The pages of recording details under the Player controls (owner choice of 2026-12-28, option 3 "One page"), in their order.
 * Marks is the one markers list with chapters, with its own colored filter. Text is the subtitles or the transcript.
 * Description (id "about") has the title, author, album, description, the comments behind one button and, in the edit mode, the source and cover.
 * Note is the one note of the recording (2026-12-28), plain text without a time, edited in place as the description.
 * FX has the sound effects of the recording (owner notes of 2026-12-28). One common More button stands at the right of the tabs.
 */
export const detailsTabIds = ["marks", "text", "about", "note", "fx"] as const;
export type DetailsTab = typeof detailsTabIds[number];
/** One tab that this Player can show; count is undefined where nothing is counted (a description has text or not). */
export type DetailsOption = { value: DetailsTab; count?: number; empty: boolean };

const key = "shravanam-details-tab";
const isTab = (value: unknown): value is DetailsTab => typeof value === "string" && (detailsTabIds as readonly string[]).includes(value);
function initialValue(): DetailsTab { try { const saved = localStorage.getItem(key); return isTab(saved) ? saved : "marks"; } catch { return "marks"; } }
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

export const detailsTabNames: Record<DetailsTab, [string, string]> = { marks: ["Markers", "Метки"], text: ["Text", "Текст"], about: ["Description", "Описание"], note: ["Note", "Заметка"], fx: ["FX", "FX"] };
/** The view of the recording materials panel (LibraryPanel) that a details page shows; Marks is the markers list of the timeline instead. */
export const detailsPanelViews = { text: "subtitles", about: "about", note: "note", fx: "effects" } as const;
/** The details page that shows a view of the Editor, for the Editor entries of the current recording (card menu, material icons). */
export function detailsTabForView(view: string | undefined): DetailsTab {
  if (view === "subtitles") return "text";
  if (view === "bookmarks" || view === "chapters") return "marks";
  if (view === "effects") return "fx";
  if (view === "note" || view === "notes") return "note";
  return "about";
}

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

/**
 * The marker kinds that the Marks page shows, chosen in the colored filter of the markers list and kept on this device; an empty choice shows every kind.
 * The Sleep segment shows both sleep kinds (owner decision of 2026-12-28): probable sleep (the signals of a sequence that ended with sleep) and the sleep stop.
 */
const markerKinds = ["bookmark", "ab", "chapter", "sleep", "pause", "rewind"] as const;
export type MarkerFilterKind = typeof markerKinds[number];
const kindsKey = "shravanam-marker-filter";
export function readMarkerFilter(storage: Pick<Storage, "getItem"> | null = globalThis.localStorage ?? null): MarkerFilterKind[] {
  try {
    const value: unknown = JSON.parse(storage?.getItem(kindsKey) ?? "null");
    const kinds = Array.isArray(value) ? markerKinds.filter(kind => value.includes(kind)) : [];
    return kinds.length < markerKinds.length ? kinds : [];
  } catch { return []; }
}
export function saveMarkerFilter(kinds: readonly string[], storage: Pick<Storage, "setItem" | "removeItem"> | null = globalThis.localStorage ?? null): MarkerFilterKind[] {
  const valid = markerKinds.filter(kind => kinds.includes(kind)), chosen = valid.length < markerKinds.length ? valid : [];
  try { if (!chosen.length) storage?.removeItem(kindsKey); else storage?.setItem(kindsKey, JSON.stringify(chosen)); } catch { /* Keep the choice for this session. */ }
  return chosen;
}
