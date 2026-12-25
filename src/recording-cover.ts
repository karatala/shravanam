import type { Library } from "./data/model";
import { youtubeCover } from "./youtube-library";
import { browserDownloadUrl } from "./download-choice";
import { youtubeAddress } from "./youtube-address";

function linkKey(value: string) {
  const youtube = browserDownloadUrl(value);
  if (youtube) return youtube;
  try { const url = new URL(value); url.hash = ""; url.searchParams.delete("t"); url.searchParams.delete("start"); return url.href; }
  catch { return value; }
}

export type RecordingTarget = { mediaId?: string | null; url?: string; title?: string };
export function recordingMediaId(library: Library | null | undefined, target: RecordingTarget) {
  if (!library) return undefined;
  const seen = new Set<string>();
  const primary = library.records.filter(record => { if (seen.has(record.id)) return false; seen.add(record.id); return true; });
  const media = primary.filter(record => record.kind === "media");
  if (target.mediaId && media.some(record => record.id === target.mediaId)) return target.mediaId;
  const sourceIds = new Set(target.url ? primary.filter(record => record.kind === "source" && linkKey(record.value.url) === linkKey(target.url!)).map(record => record.id) : []);
  const matches = media.filter(record => record.kind === "media" && !!record.value.sourceId && sourceIds.has(record.value.sourceId));
  return matches.length === 1 ? matches[0].id : undefined;
}
export function recordingCover(library: Library | null | undefined, target: RecordingTarget) {
  const mediaId = recordingMediaId(library, target);
  const saved = mediaId && library ? youtubeCover(library, mediaId) : undefined;
  if (saved) return saved;
  const media = library?.records.find(record => record.kind === "media" && record.id === mediaId);
  const source = media?.kind === "media" ? library?.records.find(record => record.kind === "source" && record.id === media.value.sourceId) : undefined;
  const sourceCover = source && library ? youtubeCover(library, source.id) : undefined;
  if (sourceCover) return sourceCover;
  const youtube = youtubeAddress(media ? source?.kind === "source" ? source.value.url : "" : target.url ?? "");
  return youtube ? `https://i.ytimg.com/vi/${youtube.videoId}/hqdefault.jpg` : undefined;
}
