import type { Library } from "./data/model";
import type { PlaybackState } from "./playback";
import { browserDownloadUrl } from "./download-choice";

export type PlaybackTarget = { mediaId?: string | null; currentId?: string | null; url?: string };
export function boundPlaybackMediaId(nativeId: string, bindings: Record<string,{mediaId:string}> | undefined, library: Library | undefined): string | undefined {
  const mediaId = bindings && Object.hasOwn(bindings,nativeId) ? bindings[nativeId]?.mediaId : undefined;
  return mediaId && library?.records.some(record => record.kind === "media" && record.id === mediaId) ? mediaId : undefined;
}
function mediaUrl(library: Library | null | undefined, mediaId: string | null | undefined) {
  const media = library?.records.find(record => record.kind === "media" && record.id === mediaId);
  const source = media?.kind === "media" ? library?.records.find(record => record.kind === "source" && record.id === media.value.sourceId) : undefined;
  return source?.kind === "source" ? browserDownloadUrl(source.value.url) : null;
}
export function samePlaybackTarget(playback: PlaybackState | undefined, target: PlaybackTarget, library?: Library | null) {
  if (!playback?.currentId) return false;
  if (target.currentId && target.currentId === playback.currentId || target.mediaId && (target.mediaId === playback.libraryMediaId || target.mediaId === playback.currentId)) return true;
  const currentUrl = browserDownloadUrl(playback.sourceUrl ?? "") ?? mediaUrl(library, playback.libraryMediaId ?? playback.currentId);
  const targetUrl = browserDownloadUrl(target.url ?? "") ?? mediaUrl(library, target.mediaId);
  return !!currentUrl && currentUrl === targetUrl;
}
export function playbackCardAction(playback: PlaybackState | undefined, target: PlaybackTarget, library?: Library | null): "open" | "pause" | "resume" {
  return samePlaybackTarget(playback, target, library) ? playback!.paused ? "resume" : "pause" : "open";
}
