import { DataError, MAX_IMAGE_BYTES, validImageDataUrl, validateLibrary, type Library, type LibraryRecord } from "./data/model";
import { parseSubtitles } from "./timed-text";

/** pinned and uploader (the comment of the channel author) come from the site when it gives them; the chapter search reads such comments first. */
export type YouTubeComment = { id: string; author: string; text: string; url: string; pinned?: boolean; uploader?: boolean };
export type MaterialAcquisition = { subtitles: "ready" | "missing" | "failed"; cover: "ready" | "missing" };
export type YouTubeLibraryMetadata = { videoId: string; chapters: unknown[]; duration?: number; subtitles: string | null; subtitleLanguage?: string; description?: string; comments?: unknown[]; thumbnail?: string | null; acquisition?: MaterialAcquisition; diagnostics?: string[] };
export function normalizeYouTubeMaterials(payload: YouTubeLibraryMetadata): YouTubeLibraryMetadata & { acquisition: MaterialAcquisition } {
  let subtitles = payload.subtitles, state: MaterialAcquisition["subtitles"] = subtitles === null ? payload.acquisition?.subtitles === "failed" ? "failed" : "missing" : "ready";
  if (subtitles !== null) { try { parseSubtitles(subtitles); } catch { subtitles = null; state = "failed"; } }
  const thumbnail = payload.thumbnail && validImageDataUrl(payload.thumbnail) ? payload.thumbnail : null;
  return { ...payload, subtitles, thumbnail, acquisition: { subtitles: state, cover: thumbnail ? "ready" : "missing" } };
}
export const commentLimits = [50, 100, 200] as const;
/** Quality of downloaded covers (`[Covers] Quality` of config.ini): normal is the 320 px preview, 720 and max ask for the largest YouTube picture (1280x720, YouTube has no larger one) and take the next smaller one when it is missing or too large. */
export const coverQualities = ["normal", "720", "max"] as const;
export type CoverQuality = typeof coverQualities[number];
export const validCoverQuality = (value: unknown): value is CoverQuality => coverQualities.includes(value as CoverQuality);
const coverSizes = ["maxresdefault", "sddefault", "hqdefault", "mqdefault"];
// Only the working directory and an exact, validated subtitle language vary by request.
export const metadataOptions = {
  // A missing maxres picture answers 404 with a gray placeholder; a reply that is not 200 goes to the next size, so the placeholder is never kept.
  artwork: { maxBytes: MAX_IMAGE_BYTES, timeoutMs: 8000, urlTemplates: { normal: ["https://i.ytimg.com/vi/{id}/mqdefault.jpg"], "720": coverSizes.map(size => `https://i.ytimg.com/vi/{id}/${size}.jpg`), max: coverSizes.map(size => `https://i.ytimg.com/vi/{id}/${size}.jpg`) } as Record<CoverQuality, string[]> },
  flags: ["--ignore-config", "--no-plugin-dirs", "--no-remote-components", "--no-cache-dir", "--no-playlist", "--no-check-formats", "--skip-download", "--ignore-no-formats-error", "--no-write-subs", "--no-write-auto-subs"],
  captionFlags: ["--write-subs", "--write-auto-subs", "--no-simulate"],
  // Automatic captions in WebVTT repeat each line and have lines of one space, which parseSubtitles does not read. The SRT form has each line one time and is about four times smaller.
  values: { "--socket-timeout": "15", "--retries": "1", "--extractor-retries": "1", "--sub-format": "srt/vtt", "--print": "%(.{id,chapters,duration,description})j", "-o": "track.%(ext)s" },
  comments: { flags: ["--write-comments", "--no-write-info-json", "--no-write-subs", "--no-write-auto-subs"], print: "%(.{id,comments})j", limits: commentLimits, arguments: "comment_sort=top;max_comments={limit},{limit},0,0,1" }
};
export function commentExtractorArguments(limit: number, client?: string) {
  if (!(commentLimits as readonly number[]).includes(limit)) throw new DataError("format");
  return `youtube:${client ? `player_client=${client};` : ""}${metadataOptions.comments.arguments.replaceAll("{limit}", String(limit))}`;
}
export function youtubeCommentPreview(payload: YouTubeLibraryMetadata, limit = 50): { videoId: string; comments: YouTubeComment[] } {
  if (!payload || !/^[\w-]{11}$/.test(payload.videoId) || !Array.isArray(payload.comments ?? []) || !(commentLimits as readonly number[]).includes(limit)) throw new DataError("format");
  const seen = new Set<string>();
  const comments: YouTubeComment[] = [];
  let chars = 0;
  for (const item of payload.comments ?? []) {
    if (!item || typeof item !== "object" || !("text" in item) || typeof item.text !== "string") continue;
    const text = item.text.trim().slice(0, 10000), author = "author" in item && typeof item.author === "string" ? item.author.slice(0, 256) : "";
    const id = "id" in item && typeof item.id === "string" && /^[\w.-]{1,256}$/.test(item.id) ? item.id : `${author}\n${text}`;
    const signature = `${author}\n${text}`;
    if (!text || seen.has(id) || seen.has(signature)) continue;
    seen.add(id); seen.add(signature); chars += text.length;
    if (chars > 1000000 || comments.length >= limit) break;
    const pinned = "is_pinned" in item && item.is_pinned === true || "pinned" in item && item.pinned === true, uploader = "author_is_uploader" in item && item.author_is_uploader === true || "uploader" in item && item.uploader === true;
    comments.push({ id, author, text, url: `https://www.youtube.com/watch?v=${payload.videoId}${id === signature ? "" : `&lc=${encodeURIComponent(id)}`}`, ...(pinned ? { pinned } : {}), ...(uploader ? { uploader } : {}) });
  }
  return { videoId: payload.videoId, comments };
}
/** The interpreter of the Android background work does not know Unicode classes, so it takes each character of a handle. */
const authorLine = (() => { try { return new RegExp("^(@[\\p{L}\\p{M}\\p{N}_.-]+)[\\t ]*\\r?\\n", "u"); } catch { return /^(@[^\s@]+)[\t ]*\r?\n/; } })();
export function savedCommentEditorText(original: string, value: string) {
  const author = authorLine.exec(original);
  if (!author || !value.startsWith(author[0])) return { prefix:"", body:value };
  return { author:author[1], prefix:author[0], body:value.slice(author[0].length) };
}

export function youtubeCommentRecord(mediaId: string, comment: YouTubeComment, library: Library): LibraryRecord | null {
  const url = youtubeLibraryUrl(library, mediaId);
  if (!comment.url.startsWith(`${url}&lc=`) && comment.url !== url) throw new DataError("reference");
  let hash = 2166136261, second = 5381;
  for (const char of `${url}\0${comment.id}`) { hash = Math.imul(hash ^ char.charCodeAt(0), 16777619); second = Math.imul(second, 33) ^ char.charCodeAt(0); }
  const id = `yt-comment-${(hash >>> 0).toString(36)}-${(second >>> 0).toString(36)}`;
  if (library.records.some(record => record.id === id)) return null;
  const original = `${comment.author ? `${comment.author}\n` : ""}${comment.text}\n\n${comment.url}`;
  return { id, kind: "text", updatedAt: 0, value: { targetId: mediaId, role: "comment", language: "", original, edited: null, cues: [] } };
}
export const validSubtitleLanguage = (value: unknown): value is string => typeof value === "string" && value.toLowerCase() !== "all" && /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8}){0,3}$/.test(value);

export function youtubeLibraryUrl(library: Library, mediaId: string): string {
  const media = library.records.find(record => record.id === mediaId);
  const source = media?.kind === "media" && library.records.find(record => record.id === media.value.sourceId);
  if (!source || source.kind !== "source" || !/^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(source.value.url)) throw new DataError("reference");
  return source.value.url;
}

export function shouldAutoLoadYouTubeMaterials(library: Library, mediaId: string, language: string) {
  if (!validSubtitleLanguage(language)) return false;
  try { youtubeLibraryUrl(library, mediaId); } catch { return false; }
  return !library.records.some(record => record.kind === "youtube-materials" && record.value.mediaId === mediaId && record.value.language.toLowerCase() === language.toLowerCase());
}

export function youtubeCover(library: Library, mediaId: string | null) {
  return library.records.find((record): record is Extract<LibraryRecord, { kind: "image" }> => record.kind === "image" && record.value.targetId === mediaId && record.value.role === "cover")?.value.dataUrl;
}

export function importYouTubeRecords(library: Library, mediaId: string, payload: YouTubeLibraryMetadata, language: string): LibraryRecord[] {
  if (!validSubtitleLanguage(language) || !payload || !Array.isArray(payload.chapters) || (payload.subtitles !== null && typeof payload.subtitles !== "string") || (payload.description !== undefined && typeof payload.description !== "string")) throw new DataError("format");
  const url = youtubeLibraryUrl(library, mediaId);
  if (url !== `https://www.youtube.com/watch?v=${payload.videoId}`) throw new DataError("reference");
  if (payload.chapters.length > 2000) throw new DataError("size");
  if (payload.thumbnail !== undefined && payload.thumbnail !== null && !validImageDataUrl(payload.thumbnail)) throw new DataError("format");
  const subtitleLanguage = payload.subtitleLanguage ?? language;
  if (!validSubtitleLanguage(subtitleLanguage)) throw new DataError("format");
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
  const subtitleId = `${prefix}-sub-${subtitleLanguage.toLowerCase()}`;
  if (payload.subtitles !== null && !existing.has(subtitleId)) {
    const cues = parseSubtitles(payload.subtitles);
    updates.push({ id: subtitleId, kind: "text", updatedAt: 0, value: { targetId: mediaId, role: "subtitle", language: subtitleLanguage, original: payload.subtitles, edited: null, cues } });
  }
  const descriptionId = `${prefix}-description`;
  if (typeof payload.description === "string" && payload.description.trim() && !existing.has(descriptionId)) updates.push({ id: descriptionId, kind: "text", updatedAt: 0, value: { targetId: mediaId, role: "description", language: "", original: payload.description.slice(0, 1000000), edited: null, cues: [] } });
  const coverId = `${prefix}-cover`;
  if (payload.thumbnail && !existing.has(coverId)) updates.push({ id: coverId, kind: "image", updatedAt: 0, value: { targetId: mediaId, role: "cover", dataUrl: payload.thumbnail } });
  const materialsId = `${prefix}-materials-${language.toLowerCase()}`;
  // Failed subtitles (for example YouTube answered HTTP 429 "Too Many Requests") are temporary: no marker, so the automatic import repeats under the attempt rule of material-attempts.ts. Missing subtitles are final.
  if (!existing.has(materialsId) && payload.acquisition?.subtitles !== "failed") updates.push({ id: materialsId, kind: "youtube-materials", updatedAt: 0, value: { mediaId, language } });
  validateLibrary({ schemaVersion: 1, records: [...library.records, ...updates] });
  return updates;
}
