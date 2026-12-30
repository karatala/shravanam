import { encodeArchive } from "./data/archive";
import { validateLibrary, type Library, type LibraryRecord } from "./data/model";
import { primaryRecords } from "./library";
import { formatTime } from "./playback";
import { parseSubtitles, type SubtitleCue } from "./timed-text";

export type SelectionFormat = "json" | "md" | "srt" | "vtt";
export type SelectedExport = { filename: string; mime: string; text: string };

function dependencies(record: LibraryRecord): string[] {
  if (record.kind === "media") return record.value.sourceId ? [record.value.sourceId] : [];
  if (["recording-state", "progress", "history", "bookmark", "segment", "chapter", "audio-effects", "youtube-materials"].includes(record.kind)) return [(record.value as { mediaId: string }).mediaId];
  if (record.kind === "note") return [record.value.targetId, ...(record.value.fragment ? [record.value.fragment.textId] : [])];
  if (record.kind === "text" || record.kind === "image") return [record.value.targetId];
  if (record.kind === "playlist") return [...record.value.mediaIds, ...(record.value.sourceId ? [record.value.sourceId] : [])];
  if (record.kind === "source" && record.value.feed) return [record.value.feed.playlistId, ...record.value.feed.items.map(item => item.mediaId)];
  return [];
}

export function selectedLibrary(library: Library, selectedIds: readonly string[]): Library {
  validateLibrary(library);
  if (!selectedIds.length || selectedIds.length > 20000) throw new Error("Select materials to export. / Выберите материалы для экспорта.");
  const records = primaryRecords(library);
  const byId = new Map(records.map(record => [record.id, record]));
  const keep = new Set<string>();
  const pending = [...new Set(selectedIds)];
  while (pending.length) {
    const id = pending.pop()!;
    if (keep.has(id)) continue;
    const record = byId.get(id);
    if (!record) throw new Error("The selected material changed. Close export and select it again. / Выбранный материал изменился. Закройте экспорт и выберите его заново.");
    keep.add(id);
    pending.push(...dependencies(record));
    if (record.kind === "source") for (const owner of records) if (owner.kind === "media" && owner.value.sourceId === id) pending.push(owner.id);
  }
  // Reference closure is portable. Unselected notes, history, settings and deletion history stay out.
  return validateLibrary({ schemaVersion: 1, records: records.filter(record => keep.has(record.id)).map(record => structuredClone(record)) });
}

function selectedText(library: Library, selectedIds: readonly string[]) {
  const selected = primaryRecords(library).filter(record => selectedIds.includes(record.id));
  return selected.length === 1 && selected[0].kind === "text" && ["subtitle", "transcript"].includes(selected[0].value.role) ? selected[0] : null;
}

export function textCues(record: Extract<LibraryRecord, { kind: "text" }>): SubtitleCue[] {
  if (record.value.edited !== null) return parseSubtitles(record.value.edited);
  if (record.value.cues.length) return record.value.cues;
  return parseSubtitles(record.value.original);
}

export function selectionFormats(library: Library, selectedIds: readonly string[]): SelectionFormat[] {
  const record = selectedText(library, selectedIds);
  if (record) { try { if (textCues(record).length) return ["json", "md", "srt", "vtt"]; } catch {} }
  return ["json", "md"];
}

function timestamp(time: number, separator = ".") {
  const milliseconds = Math.round(time * 1000);
  return `${String(Math.floor(milliseconds / 3600000)).padStart(2, "0")}:${String(Math.floor(milliseconds / 60000) % 60).padStart(2, "0")}:${String(Math.floor(milliseconds / 1000) % 60).padStart(2, "0")}${separator}${String(milliseconds % 1000).padStart(3, "0")}`;
}

function markdown(library: Library, selectedIds: readonly string[]) {
  const records = primaryRecords(library);
  const byId = new Map(records.map(record => [record.id, record]));
  const groups = new Map<string, string[]>();
  for (const record of records.filter(item => selectedIds.includes(item.id))) {
    const targetId = record.kind === "note" || record.kind === "text" ? record.value.targetId : record.kind === "bookmark" || record.kind === "segment" || record.kind === "chapter" ? record.value.mediaId : record.id;
    const target = byId.get(targetId);
    const owner = target?.kind === "media" ? target : records.find(item => item.kind === "media" && item.value.sourceId === targetId);
    const sourceId = owner?.kind === "media" ? owner.value.sourceId : target?.kind === "source" ? target.id : null;
    const source = sourceId ? byId.get(sourceId) : undefined;
    const url = source?.kind === "source" ? source.value.url : "";
    const ownerId = owner?.id ?? targetId;
    if (!groups.has(ownerId)) groups.set(ownerId, [`# ${owner?.kind === "media" ? owner.value.title : target?.kind === "source" ? target.value.title : record.kind}\n${url}`.trim()]);
    const blocks = groups.get(ownerId)!;
    const position = (time: number) => {
      if (!url) return formatTime(time);
      const link = new URL(url);
      if (["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"].includes(link.hostname)) link.searchParams.set("t", String(Math.floor(time)));
      return `[${formatTime(time)}](${link.href})`;
    };
    if (record.kind === "text") blocks.push(`## ${record.value.role}${record.value.language ? ` · ${record.value.language}` : ""}\n\n${record.value.edited ?? (record.value.cues.length ? record.value.cues.map(cue => `${position(cue.start)}\n${cue.text}`).join("\n\n") : record.value.original)}`);
    else if (record.kind === "note") blocks.push(`${record.value.time === null ? "" : position(record.value.time) + "\n\n"}${record.value.text}${record.value.fragment ? `\n\n> ${record.value.fragment.quote.replace(/\n/g, "\n> ")}` : ""}`);
    else if (record.kind === "bookmark") blocks.push(`${position(record.value.time)}\n\n${record.value.label}`);
    else if (record.kind === "chapter") blocks.push(`${position(record.value.start)}\n\n${record.value.title}`);
  }
  return [...groups.values()].map(blocks => blocks.join("\n\n")).join("\n\n");
}

export async function exportSelected(library: Library, selectedIds: readonly string[], format: SelectionFormat): Promise<SelectedExport> {
  const subset = selectedLibrary(library, selectedIds);
  if (!selectionFormats(subset, selectedIds).includes(format)) throw new Error("Select one timed subtitle or transcript to export SRT/VTT. / Для SRT/VTT выберите одни субтитры или расшифровку с временем.");
  if (format === "json") return { filename: "shravanam-selected.json", mime: "application/json", text: await encodeArchive(subset) };
  if (format === "md") return { filename: "shravanam-selected.md", mime: "text/markdown", text: markdown(subset, selectedIds) };
  const cues = textCues(selectedText(subset, selectedIds)!);
  const body = cues.map((cue, idx) => `${format === "srt" ? `${idx + 1}\n` : ""}${timestamp(cue.start, format === "srt" ? "," : ".")} --> ${timestamp(cue.end, format === "srt" ? "," : ".")}\n${cue.text}`).join("\n\n");
  return { filename: `shravanam-selected.${format}`, mime: format === "vtt" ? "text/vtt" : "application/x-subrip", text: `${format === "vtt" ? "WEBVTT\n\n" : ""}${body}\n` };
}
