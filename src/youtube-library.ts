import { DataError, validateLibrary, type Library, type LibraryRecord } from "./data/model";
import { parseSubtitles } from "./timed-text";

export type YouTubeLibraryMetadata = { videoId: string; chapters: unknown[]; duration?: number; subtitles: string | null };
// Only the working directory and an exact, validated subtitle language vary by request.
export const metadataOptions = {
  flags: ["--ignore-config", "--no-plugin-dirs", "--no-remote-components", "--no-cache-dir", "--no-playlist", "--no-check-formats", "--skip-download", "--ignore-no-formats-error", "--write-subs", "--write-auto-subs", "--no-simulate"],
  values: { "--socket-timeout": "15", "--retries": "1", "--extractor-retries": "1", "--sub-format": "vtt", "--print": "%(.{id,chapters,duration})j", "-o": "track.%(ext)s" }
};
export const validSubtitleLanguage = (value: unknown): value is string => typeof value === "string" && value.toLowerCase() !== "all" && /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8}){0,3}$/.test(value);

export function youtubeLibraryUrl(library: Library, mediaId: string): string {
  const media = library.records.find(record => record.id === mediaId);
  const source = media?.kind === "media" && library.records.find(record => record.id === media.value.sourceId);
  if (!source || source.kind !== "source" || !/^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(source.value.url)) throw new DataError("reference");
  return source.value.url;
}

export function importYouTubeRecords(library: Library, mediaId: string, payload: YouTubeLibraryMetadata, language: string): LibraryRecord[] {
  if (!validSubtitleLanguage(language) || !payload || !Array.isArray(payload.chapters) || (payload.subtitles !== null && typeof payload.subtitles !== "string")) throw new DataError("format");
  const url = youtubeLibraryUrl(library, mediaId);
  if (url !== `https://www.youtube.com/watch?v=${payload.videoId}`) throw new DataError("reference");
  if (payload.chapters.length > 2000) throw new DataError("size");
  // YouTube IDs are case-sensitive; portable library IDs contain only lowercase ASCII.
  const prefix = "yt-" + Array.from(payload.videoId, value => value.charCodeAt(0).toString(16)).join("");
  const existing = new Set(library.records.map(record => record.id));
  const starts = new Set(library.records.flatMap(record => record.kind === "chapter" && record.value.mediaId === mediaId ? [Math.round(record.value.start * 1000)] : []));
  const updates: LibraryRecord[] = [];
  const chapters = payload.chapters.filter((item): item is { start_time: number; end_time?: number; title?: string } =>
    typeof item === "object" && item !== null && "start_time" in item && typeof item.start_time === "number" && Number.isFinite(item.start_time) && item.start_time >= 0
  ).sort((first, second) => first.start_time - second.start_time);
  for (const [index, chapter] of chapters.entries()) {
    const millis = Math.round(chapter.start_time * 1000);
    const id = `${prefix}-ch-${millis.toString(36)}`;
    if (existing.has(id) || starts.has(millis)) continue;
    const fallback = chapters[index + 1]?.start_time ?? payload.duration;
    const end = Number.isFinite(chapter.end_time) ? chapter.end_time! : Number.isFinite(fallback) ? fallback! : chapter.start_time;
    starts.add(millis);
    updates.push({ id, kind: "chapter", updatedAt: 0, value: { mediaId, start: chapter.start_time, end: Math.max(chapter.start_time, end), title: (typeof chapter.title === "string" && chapter.title.trim().slice(0, 4096)) || String(index + 1) } });
  }
  const subtitleId = `${prefix}-sub-${language.toLowerCase()}`;
  if (payload.subtitles !== null && !existing.has(subtitleId)) {
    const cues = parseSubtitles(payload.subtitles);
    updates.push({ id: subtitleId, kind: "text", updatedAt: 0, value: { targetId: mediaId, role: "subtitle", language, original: payload.subtitles, edited: null, cues } });
  }
  if (!chapters.length && payload.subtitles === null) throw new Error("No chapters or subtitles in this language were found. Try another subtitle language. / У ролика нет глав и субтитров на выбранном языке. Попробуйте другой язык субтитров.");
  validateLibrary({ schemaVersion: 1, records: [...library.records, ...updates] });
  return updates;
}
