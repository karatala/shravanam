import { iconPaths, type IconName } from "./icon-paths";
import { markerName } from "./timeline";
import { timelineMarkerColors } from "./timeline-colors";

type MarkerKind = keyof typeof timelineMarkerColors;
type SeekPoint = { id: string; kind: MarkerKind; time: number; end?: number; label?: string };

export const timelineMarkerIcons = {
  chapter: "chapter", bookmark: "bookmark", ab: "abLoop", note: "note", subtitle: "subtitles",
  pause: "pause", rewind: "rewind", signal: "noise", sleep: "moon", returnPoint: "history",
} as const satisfies Record<MarkerKind, IconName>;

const captions = {
  chapter: ["Chapter", "Глава"],
  note: ["Note", "Заметка"],
  subtitle: ["Subtitle", "Субтитры"],
  returnPoint: ["Return point", "Точка возврата"],
} as const;

export function timelineSeekMarkers(points: readonly SeekPoint[], duration: number, russian: boolean) {
  if (!Number.isFinite(duration) || duration <= 0) return [];
  return points.filter(point => Number.isFinite(point.time) && point.time >= 0 && point.time <= duration)
    .map(({ id, kind, time, end, label }) => ({
      id: `${kind}:${id}`, time,
      end: (kind === "note" || kind === "subtitle") && end !== undefined && Number.isFinite(end) && end > time ? Math.min(duration, end) : undefined,
      label: label?.trim() || (kind === "chapter" || kind === "note" || kind === "subtitle" || kind === "returnPoint"
        ? captions[kind][russian ? 1 : 0] : markerName(kind, russian)),
      color: timelineMarkerColors[kind],
      icon: iconPaths[timelineMarkerIcons[kind]],
    })).sort((first, second) => first.time - second.time);
}
