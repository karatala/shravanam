import type { SleepMarker, SleepTimelineMarker } from "./sleep";

export const markerKinds = ["pause", "rewind", "signal", "sleep", "bookmark"] as const;
export function markerName(kind: SleepTimelineMarker["kind"], russian: boolean) {
  const names = { pause: ["Pause", "Пауза"], rewind: ["Rewind", "Перемотка назад"], signal: ["Signal", "Сигнал сна"], sleep: ["Sleep pause", "Остановка по таймеру"], bookmark: ["Bookmark", "Закладка"] };
  return names[kind][russian ? 1 : 0];
}
export function combineTimeline(events: SleepTimelineMarker[], bookmarks: SleepTimelineMarker[]) {
  const ids = new Set<string>();
  const marks = [...events, ...bookmarks].filter(mark => {
    if (ids.has(mark.id)) return false;
    ids.add(mark.id);
    return true;
  });
  const eventTimes = new Set(events.filter(mark => mark.kind === "bookmark").map(mark => Math.round(mark.time * 1000)));
  return marks.filter(mark => !bookmarks.includes(mark) || !eventTimes.has(Math.round(mark.time * 1000))).map(mark => mark.kind === "bookmark" ? { ...mark, label: mark.label || bookmarks.find(item => Math.abs(item.time - mark.time) < 0.1 && item.label?.trim())?.label } : mark).sort((first, second) => first.time - second.time || first.createdAt - second.createdAt);
}
export function groupTimelinePositions(marks: SleepTimelineMarker[]) {
  const groups = new Map<string, { marker: SleepTimelineMarker; entries: SleepTimelineMarker[] }>();
  for (const marker of marks) {
    const key = `${marker.kind}:${Math.round(marker.time * 10)}:${marker.label?.trim() ?? ""}`;
    const group = groups.get(key);
    if (group) group.entries.push(marker); else groups.set(key, { marker, entries: [marker] });
  }
  return [...groups.values()].sort((first, second) => second.marker.createdAt - first.marker.createdAt);
}
export function resumeMarkers(events: SleepTimelineMarker[], marker?: SleepMarker | null) {
  if (!marker || marker.pausedAt === null) return [];
  const stop = events.filter(event => event.kind === "sleep" && Math.abs(event.time - marker.pausedAt!) < 0.1).sort((first, second) => second.createdAt - first.createdAt)[0];
  const start = events.filter(event => event.kind === "signal" && Math.abs(event.time - marker.time) < 0.1 && (!stop || event.createdAt <= stop.createdAt)).sort((first, second) => second.createdAt - first.createdAt)[0];
  const signals = events.filter(event => event.kind === "signal" && event.time >= marker.time && event.time <= marker.pausedAt! && (!start || event.createdAt >= start.createdAt) && (!stop || event.createdAt <= stop.createdAt)).sort((first, second) => second.createdAt - first.createdAt);
  const candidates = [{ kind: "signal" as const, label: "start", time: marker.time }, ...(signals[0] ? [{ kind: "signal" as const, label: "last", time: signals[0].time }] : []), { kind: "sleep" as const, label: "stop", time: marker.pausedAt }];
  return candidates.filter((entry, idx) => candidates.findIndex(other => Math.abs(entry.time - other.time) < 0.1) === idx);
}
