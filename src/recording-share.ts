import { browserDownloadUrl } from "./download-choice";
import type { Library } from "./data/model";
import { primaryRecords } from "./library";
import { formatTime } from "./playback";

export function recordingShare(library: Library, mediaId: string) {
  const records = primaryRecords(library);
  const media = records.find(record => record.kind === "media" && record.id === mediaId);
  if (media?.kind !== "media") throw new Error("Recording not found / Запись не найдена");
  const source = records.find(record => record.kind === "source" && record.id === media.value.sourceId);
  const url = source?.kind === "source" ? source.value.url : "";
  const chunks = [media.value.title, url].filter(Boolean);
  const position = (time: number) => {
    if (!url) return formatTime(time);
    const link = new URL(url);
    link.searchParams.set("t", String(Math.floor(time)));
    return `${formatTime(time)} ${link.href}`;
  };
  for (const record of records) {
    if (record.kind === "text" && [mediaId, media.value.sourceId].includes(record.value.targetId)) {
      const value = record.value;
      chunks.push(`${value.role} (${value.language})\n${value.edited ?? (value.cues.length ? value.cues.map(cue => `${position(cue.start)}\n${cue.text}`).join("\n\n") : value.original)}`);
      if (value.edited !== null && value.original && value.original !== value.edited) chunks.push(`Original (${value.language})\n${value.original}`);
    } else if (record.kind === "note" && [mediaId, media.value.sourceId].includes(record.value.targetId)) chunks.push(`${record.value.time === null ? "" : position(record.value.time) + "\n"}${record.value.text}${record.value.fragment ? "\n" + record.value.fragment.quote : ""}`);
    else if (record.kind === "bookmark" && record.value.mediaId === mediaId) chunks.push(`${position(record.value.time)}\n${record.value.label}`);
    else if (record.kind === "chapter" && record.value.mediaId === mediaId) chunks.push(`${position(record.value.start)}\n${record.value.title}`);
  }
  const videoUrl = source?.kind === "source" && source.value.sourceType === "video" ? browserDownloadUrl(url) ?? url : null;
  return { title: media.value.title, text: chunks.join("\n\n"), videoUrl };
}
