import type { SleepMarker, SleepTimelineMarker } from "./sleep";

export const defaultMergeSeconds = 5;
function mergeWindow(value: number) { return Number.isInteger(value) && value >= 1 && value <= 60 ? value : defaultMergeSeconds; }

export const markerKinds = ["pause", "rewind", "signal", "sleep", "bookmark"] as const;
export function markerName(kind: SleepTimelineMarker["kind"], russian: boolean) {
  const names = { pause: ["Pause", "Пауза"], rewind: ["Rewind", "Перемотка назад"], signal: ["Signal", "Сигнал сна"], sleep: ["Sleep pause", "Остановка по таймеру"], bookmark: ["Bookmark", "Закладка"] };
  return names[kind][russian ? 1 : 0];
}
export function combineTimeline(events: SleepTimelineMarker[], bookmarks: SleepTimelineMarker[]) {
  const ids = new Set<string>(), eventIds = new Set(events.map(event => event.id)), marks: SleepTimelineMarker[] = [];
  for (const event of events) {
    if (ids.has(event.id)) continue;
    ids.add(event.id);
    const label = event.kind === "bookmark" ? event.label?.trim() || bookmarks.find(item => Math.abs(item.time - event.time) < 0.1 && item.label?.trim())?.label : event.label;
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
    const key = `${marker.kind}:${marker.label?.trim() ?? ""}`, group = latest.get(key);
    if (group && marker.time - group.marker.time <= window) group.entries.push(marker);
    else { const next = { marker, entries: [marker] }; groups.push(next); latest.set(key, next); }
  }
  const latestTime = (entries: SleepTimelineMarker[]) => entries.reduce((time, mark) => Math.max(time, mark.createdAt), 0);
  return groups.sort((first, second) => latestTime(second.entries) - latestTime(first.entries));
}
export const bookmarkTimeline = (marks: SleepTimelineMarker[]) => marks.filter(mark => mark.kind === "bookmark");
export type ActivityBin = { start: number; end: number; count: number; intensity: number; kinds: Partial<Record<SleepTimelineMarker["kind"], number>>; labels: string[] };
export function activityHeatmap(marks: SleepTimelineMarker[], duration: number, seconds = defaultMergeSeconds): ActivityBin[] {
  if (!Number.isFinite(duration) || duration <= 0) return [];
  const width = Math.max(mergeWindow(seconds), duration / 160), bins = new Map<number, ActivityBin>(), ids = new Set<string>();
  for (const marker of marks) {
    if (marker.kind === "bookmark" || !Number.isFinite(marker.time) || marker.time < 0 || marker.time > duration || ids.has(marker.id)) continue;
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
export function resumeMarkers(events: SleepTimelineMarker[], marker?: SleepMarker | null) {
  if (!marker || marker.pausedAt === null) return [];
  const stop = events.filter(event => event.kind === "sleep" && Math.abs(event.time - marker.pausedAt!) < 0.1).sort((first, second) => second.createdAt - first.createdAt)[0];
  const start = events.filter(event => event.kind === "signal" && Math.abs(event.time - marker.time) < 0.1 && (!stop || event.createdAt <= stop.createdAt)).sort((first, second) => second.createdAt - first.createdAt)[0];
  const signals = events.filter(event => event.kind === "signal" && event.time >= marker.time && event.time <= marker.pausedAt! && (!start || event.createdAt >= start.createdAt) && (!stop || event.createdAt <= stop.createdAt)).sort((first, second) => second.createdAt - first.createdAt);
  const candidates = [{ kind: "signal" as const, label: "start", time: marker.time }, ...(signals[0] ? [{ kind: "signal" as const, label: "last", time: signals[0].time }] : []), { kind: "sleep" as const, label: "stop", time: marker.pausedAt }];
  return candidates.filter((entry, idx) => candidates.findIndex(other => Math.abs(entry.time - other.time) < 0.1) === idx);
}
