import { extractLibraryMetadata } from "./youtube.js";
import { youtubeLibraryUrl, youtubeCommentPreview, normalizeYouTubeMaterials } from "../src/youtube-library.ts";
import { DataError } from "../src/data/model.ts";
import { validLibraryCommand } from "../src/library.ts";
/** @import { LibraryRequest } from "../src/library-client.ts" */

/**
 * Library requests that read YouTube: comments, the large cover, and the description, chapters and subtitles. They run beside the queue of the player. Null means another request.
 * @param {{ library: any, extract: any, coverCache: any, diagnostics: any, signal: AbortSignal, readonly closing: boolean, readonly coverQuality: string, libraryState: () => object }} host
 */
export function createLibraryMaterials(host) {
  const { library, coverCache, diagnostics, signal } = host;
  /** @type {any} */
  const extract = host.extract ?? extractLibraryMetadata;
  return (/** @type {LibraryRequest} */ request) => {
    if (request.type === "youtube-comments") {
      const url = youtubeLibraryUrl(library.snapshot(), request.mediaId);
      return extract(url, "en", signal, { comments: true, limit: request.limit }).then((/** @type {any} */ payload) => {
        if (host.closing || youtubeLibraryUrl(library.snapshot(), request.mediaId) !== url) throw new DataError("changed");
        return youtubeCommentPreview(payload, request.limit);
      });
    }
    // The large cover of the chosen quality from the cache of this device (src/cover-cache.ts); it never goes into the library.
    if (request.type === "youtube-cover") {
      const url = youtubeLibraryUrl(library.snapshot(), request.mediaId);
      return coverCache.get(new URL(url).searchParams.get("v") ?? "", host.coverQuality, signal).then((/** @type {string | null} */ thumbnail) => ({ thumbnail }));
    }
    if (request.type === "command" && request.command?.type === "import-youtube" && validLibraryCommand(request.command)) {
      const { mediaId, language } = request.command;
      const generation = library.generation();
      const url = youtubeLibraryUrl(library.snapshot(), mediaId);
      return extract(url, language, signal).then(normalizeYouTubeMaterials).then(async (/** @type {any} */ payload) => {
        if (host.closing) throw new DataError("changed");
        await library.importYouTube(mediaId, payload, language, generation);
        diagnostics.add(payload.acquisition.subtitles === "failed" ? "warning" : "info", "materials.acquire", `Metadata imported; subtitles=${payload.acquisition.subtitles}; cover=${payload.acquisition.cover}`);
        for (const detail of (payload.diagnostics ?? []).slice(0, 4)) diagnostics.add("warning", "materials.subtitles", detail);
        return {...host.libraryState(), materials: payload.acquisition};
      }).catch((/** @type {any} */ problem) => { diagnostics.add("error", "materials.acquire", `${problem.message ?? "Metadata acquisition failed"}${problem.diagnostic ? ": " + problem.diagnostic : ""}`); throw problem; });
    }
    return null;
  };
}
