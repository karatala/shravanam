import type { Library } from "./data/model";
import { primaryRecords } from "./library";

export type EditorPoint = { id: string; recordId: string; time: number; end?: number; kind: "chapter" | "bookmark" | "note" | "subtitle"; label: string };
export function editorPoints(library: Library, mediaId: string | null, subtitleId?: string): EditorPoint[] {
  const records = primaryRecords(library);
  const media = records.find(record => record.kind === "media" && record.id === mediaId);
  if (media?.kind !== "media") return [];
  const points: EditorPoint[] = [];
  for (const record of records) {
    if (record.kind === "chapter" && record.value.mediaId === mediaId) points.push({ id: record.id, recordId: record.id, time: record.value.start, end: record.value.end, kind: "chapter", label: record.value.title });
    else if (record.kind === "bookmark" && record.value.mediaId === mediaId) points.push({ id: record.id, recordId: record.id, time: record.value.time, kind: "bookmark", label: record.value.label });
    else if (record.kind === "note" && [mediaId, media.value.sourceId].includes(record.value.targetId)) {
      const time = record.value.time ?? record.value.fragment?.start;
      if (time !== undefined) points.push({ id: record.id, recordId: record.id, time, end: record.value.fragment?.end, kind: "note", label: record.value.text });
    }
    else if (record.kind === "text" && record.id === subtitleId && [mediaId, media.value.sourceId].includes(record.value.targetId)) record.value.cues.forEach((cue, idx) => points.push({ id: record.id + ":" + idx, recordId: record.id, time: cue.start, end: cue.end, kind: "subtitle", label: cue.text }));
  }
  return points.sort((first, second) => first.time - second.time || first.id.localeCompare(second.id));
}
export function nearbyEditorPoints(points: EditorPoint[], time: number) {
  const active = points.filter(point => point.end !== undefined ? point.time <= time && time < point.end : Math.abs(point.time - time) <= 15);
  return (active.length ? active : [...points].sort((first, second) => Math.abs(first.time - time) - Math.abs(second.time - time))).slice(0, 4);
}
