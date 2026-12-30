import type { SavedShare } from "./recording-transfer";
import type { SleepTimelineMarker } from "./sleep";

/** The kinds that can color a cell of the Player strip, in the order of priority when one cell has several events (owner choice of 2026-12-29, slider 3). */
export const stripKindOrder = ["sleep", "bookmark", "chapter", "ab", "pause", "rewind"] as const;
export type StripKind = typeof stripKindOrder[number];
export type StripCell = { start: number; end: number; passed: boolean; /** The device already has this part of the recording. */ saved: boolean; kind: StripKind | null; counts: Partial<Record<StripKind, number>> };

/** The kind of the strip that shows a marker: both sleep kinds (probable sleep and sleep stop) are one Sleep kind, as in the filter. */
export const stripKind = (kind: SleepTimelineMarker["kind"] | "chapter"): StripKind => kind === "signal" ? "sleep" : kind;

/**
 * The cells of the Player strip (slider 3, "all inside one bar"): equal parts of the recording. A cell takes the color of the most important kind of its events, also ahead of the current place; a cell without events is passed or ahead.
 * A cell is saved when the middle of it is inside a saved part of the file. Kinds that the filter hides do not color a cell. Chapters count at their start, A-B segments at their start.
 */
export function stripCells(count: number, duration: number, time: number, marks: readonly SleepTimelineMarker[], chapters: readonly { time: number }[], shown: readonly StripKind[], saved: readonly SavedShare[] = []): StripCell[] {
  if (!(count > 0) || !Number.isFinite(duration) || duration <= 0) return [];
  const cells: StripCell[] = Array.from({ length: count }, (_, idx) => ({ start: idx * duration / count, end: (idx + 1) * duration / count, passed: idx * duration / count < time, saved: saved.some(([from, to]) => from <= (idx + 0.5) / count && (idx + 0.5) / count < to), kind: null, counts: {} }));
  const place = (at: number, kind: StripKind) => {
    if (!shown.includes(kind) || !Number.isFinite(at) || at < 0 || at > duration) return;
    const cell = cells[Math.min(count - 1, Math.floor(at / duration * count))]!;
    cell.counts[kind] = (cell.counts[kind] ?? 0) + 1;
  };
  for (const mark of marks) place(mark.time, stripKind(mark.kind));
  for (const chapter of chapters) place(chapter.time, "chapter");
  for (const cell of cells) cell.kind = stripKindOrder.find(kind => cell.counts[kind]) ?? null;
  return cells;
}

/** The small kinds share the lowest layer of a cell; among them this order decides (owner note of 2026-12-29). */
const smallKinds = ["sleep", "ab", "pause", "rewind"] as const;
/**
 * The layers of a cell in the "colored lower part" look: a chapter is the highest part, a bookmark the middle one and the most important small kind the lowest one.
 * They are drawn over each other from high to low, so every kind of the cell stays visible.
 */
export function stripLayers(cell: StripCell) {
  return { chapter: !!cell.counts.chapter, bookmark: !!cell.counts.bookmark, small: smallKinds.find(kind => cell.counts[kind]) ?? null };
}
