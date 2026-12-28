import type { SleepMarker, SleepTimelineMarker } from "./sleep";

export const defaultMergeSeconds = 5;
function mergeWindow(value: number) { return Number.isInteger(value) && value >= 1 && value <= 60 ? value : defaultMergeSeconds; }

export const markerKinds = ["pause", "rewind", "signal", "sleep", "bookmark"] as const;
export function markerName(kind: SleepTimelineMarker["kind"], russian: boolean) {
  // The two sleep kinds (owner decision of 2026-12-28): "signal" is a probable sleep (a signal of a sequence that ended with sleep), "sleep" is the stop by the timer. Their names are placeholders and are never stored.
  const names = { pause: ["Pause", "Пауза"], rewind: ["Rewind", "Перемотка назад"], signal: ["Probable sleep", "Предположительный сон"], sleep: ["Sleep stop", "Остановка по сну"], bookmark: ["Bookmark", "Закладка"], ab: ["Segment", "Отрезок"] };
  return names[kind][russian ? 1 : 0];
}
/** Default names that earlier versions could keep as text: the row shows its placeholder instead. A name of the person stays. */
const oldSleepNames = new Set(["Signal", "Сигнал сна", "Sleep pause", "Остановка по таймеру", "Sleep", "Сон"]);
/**
 * The signals that belong to a sequence that ended with sleep. A sequence starts at the signal at the "from" place of its sleep marker and ends at that marker.
 * Earlier versions saved every signal; the signals of an interrupted sequence are not shown and not counted, and they stay in the saved data.
 */
export function confirmedSleepSignals(events: SleepTimelineMarker[]) {
  const signals = events.filter(event => event.kind === "signal").sort((first, second) => first.createdAt - second.createdAt);
  const stops = events.filter(event => event.kind === "sleep").sort((first, second) => first.createdAt - second.createdAt);
  const confirmed = new Set<string>();
  let previousStop = -Infinity;
  for (const stop of stops) {
    const before = signals.filter(signal => signal.createdAt <= stop.createdAt && signal.createdAt > previousStop);
    const first = stop.from === undefined ? undefined : [...before].reverse().find(signal => Math.abs(signal.time - stop.from!) < 0.1);
    for (const signal of first ? before.filter(item => item.createdAt >= first.createdAt) : []) confirmed.add(signal.id);
    previousStop = stop.createdAt;
  }
  return confirmed;
}
export function combineTimeline(events: SleepTimelineMarker[], bookmarks: SleepTimelineMarker[]) {
  const ids = new Set<string>(), eventIds = new Set(events.map(event => event.id)), marks: SleepTimelineMarker[] = [], confirmed = confirmedSleepSignals(events);
  for (const event of events) {
    if (ids.has(event.id) || event.kind === "signal" && !confirmed.has(event.id)) continue;
    ids.add(event.id);
    const label = event.kind === "bookmark" ? event.label?.trim() || bookmarks.find(item => Math.abs(item.time - event.time) < 0.1 && item.label?.trim())?.label : (event.kind === "signal" || event.kind === "sleep") && oldSleepNames.has(event.label?.trim() ?? "") ? undefined : event.label;
    marks.push(label === event.label ? event : { ...event, label });
  }
  for (const bookmark of bookmarks) {
    if (ids.has(bookmark.id)) continue;
    ids.add(bookmark.id);
    if (marks.some(mark => mark.kind === "bookmark" && eventIds.has(mark.id) && Math.abs(mark.time - bookmark.time) < 0.1 && (!bookmark.label?.trim() || bookmark.label.trim() === mark.label?.trim()))) continue;
    marks.push(bookmark);
  }
  return marks.sort((first, second) => first.time - second.time || first.createdAt - second.createdAt);
}
export function groupTimelinePositions(marks: SleepTimelineMarker[], seconds = defaultMergeSeconds) {
  const groups: { marker: SleepTimelineMarker; entries: SleepTimelineMarker[] }[] = [];
  const latest = new Map<string, typeof groups[number]>(), window = mergeWindow(seconds);
  for (const marker of [...marks].sort((first, second) => first.time - second.time || first.createdAt - second.createdAt)) {
    // Each A-B segment stays its own row.
    const key = marker.kind === "ab" ? `ab:${marker.id}` : `${marker.kind}:${marker.label?.trim() ?? ""}`, group = latest.get(key);
    if (group && marker.time - group.marker.time <= window) group.entries.push(marker);
    else { const next = { marker, entries: [marker] }; groups.push(next); latest.set(key, next); }
  }
  const latestTime = (entries: SleepTimelineMarker[]) => entries.reduce((time, mark) => Math.max(time, mark.createdAt), 0);
  return groups.sort((first, second) => latestTime(second.entries) - latestTime(first.entries));
}
export const bookmarkTimeline = (marks: SleepTimelineMarker[]) => marks.filter(mark => mark.kind === "bookmark");
export type SleepPosition = { id: string; time: number; pausedAt: number; createdAt: number };
export function sleepPositions(events: SleepTimelineMarker[], marker?: SleepMarker | null): SleepPosition[] {
  const positions: SleepPosition[] = [], seen = new Set<string>();
  const latest = marker && marker.pausedAt !== null ? events.filter(event => event.kind === "sleep" && Math.abs(event.time - marker.pausedAt!) < 0.1).sort((first, second) => second.createdAt - first.createdAt)[0] : undefined;
  for (const event of events) {
    if (event.kind !== "sleep" || seen.has(event.id)) continue;
    seen.add(event.id);
    const time = event.from ?? (event.id === latest?.id ? marker?.time : undefined);
    if (time === undefined || !Number.isFinite(time) || time < 0) continue;
    positions.push({ id: event.id, time, pausedAt: event.time, createdAt: event.createdAt });
  }
  return positions.sort((first, second) => second.createdAt - first.createdAt);
}
export type ActivityBin = { start: number; end: number; count: number; intensity: number; kinds: Partial<Record<SleepTimelineMarker["kind"], number>>; labels: string[] };
export function activityHeatmap(marks: SleepTimelineMarker[], duration: number, seconds = defaultMergeSeconds): ActivityBin[] {
  if (!Number.isFinite(duration) || duration <= 0) return [];
  const width = Math.max(mergeWindow(seconds), duration / 160), bins = new Map<number, ActivityBin>(), ids = new Set<string>();
  for (const marker of marks) {
    if (marker.kind === "bookmark" || marker.kind === "ab" || !Number.isFinite(marker.time) || marker.time < 0 || marker.time > duration || ids.has(marker.id)) continue;
    ids.add(marker.id);
    const index = Math.min(Math.ceil(duration / width) - 1, Math.floor(marker.time / width)), start = index * width;
    const bin = bins.get(index) ?? { start, end: Math.min(duration, start + width), count: 0, intensity: 0, kinds: {}, labels: [] };
    bin.count++; bin.kinds[marker.kind] = (bin.kinds[marker.kind] ?? 0) + 1;
    const label = marker.label?.trim(); if (label && bin.labels.length < 5 && !bin.labels.includes(label)) bin.labels.push(label);
    bins.set(index, bin);
  }
  const maximum = Math.max(0, ...[...bins.values()].map(bin => bin.count));
  return [...bins.values()].sort((first, second) => first.start - second.start).map(bin => ({ ...bin, intensity: Math.log1p(bin.count) / Math.log1p(maximum) }));
}
