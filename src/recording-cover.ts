import type { Library } from "./data/model";
import { youtubeCover } from "./youtube-library";

function linkKey(value: string) {
  try { const url = new URL(value); url.hash = ""; url.searchParams.delete("t"); url.searchParams.delete("start"); return url.href; }
  catch { return value; }
}

// Titles are a visual fallback only. Never use this match to open or modify media.
export function recordingCover(library: Library | null | undefined, target: { mediaId?: string | null; url?: string; title?: string }) {
  if (!library) return undefined;
  const direct = target.mediaId ? youtubeCover(library, target.mediaId) : undefined;
  if (direct) return direct;
  const sourceIds = new Set(target.url ? library.records.filter(record => record.kind === "source" && linkKey(record.value.url) === linkKey(target.url!)).map(record => record.id) : []);
  const media = library.records.filter(record => record.kind === "media" && (sourceIds.size ? !!record.value.sourceId && sourceIds.has(record.value.sourceId) : !!target.title && (record.value.title === target.title || record.value.file?.name === target.title)));
  return media.length === 1 ? youtubeCover(library, media[0].id) : undefined;
}
