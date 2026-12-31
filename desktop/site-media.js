import { createHash } from "node:crypto";
import { siteSource as sharedSiteSource, siteMediaExtension, siteMediaFromPage, SiteMediaError } from "../src/sites/resolve.ts";
import { mediaRedirect, siteFetchPolicy, siteSessionAllowed } from "../src/sites/fetch-policy.ts";
import { fetchSitePage, fetchWithHttpFallback, localAddressGuard } from "./site-fetch.js";
import { httpsUpgrade } from "../src/sites/https.ts";
import { siteSessionHeader } from "./site-sessions.js";
import { errorFacts } from "./error-facts.js";
/** @import { SiteAuth } from "../src/sites/provider.ts" */
/** @import { FetchPage, PageTools, SiteStream } from "./types.d.ts" */
/** @import { SiteSource } from "../src/sites/resolve.ts" */

/**
 * Recordings on sites other than YouTube. Shared TypeScript owns link matching, page parsing and cookie rules;
 * this adapter only reads pages and finds the final media address. Media addresses and cookies stay in memory.
 */
const hostName = (/** @type {string} */ url) => (/^https?:\/\/([^/?#]+)/i.exec(url)?.[1] ?? "").replace(/^www\./, "");
const failure = (/** @type {string} */ code, /** @type {string} */ url) => Object.assign(new Error(`Site recording failed: ${code}`), { code: `site-${code}`, mediaName: hostName(url) });

/** A site recording link with a stable private key, or an error with code "youtube-link" for an unsupported address. */
export function siteSource(/** @type {unknown} */ input) {
  const source = typeof input === "string" ? sharedSiteSource(input.trim()) : null;
  if (!source) throw Object.assign(new Error("Invalid link"), { code: "youtube-link", mediaName: String(input).slice(0, 200) });
  return { ...source, id: createHash("sha256").update(`site\0${source.url}`).digest("hex"), site: true };
}
export function isSiteSource(/** @type {unknown} */ input) { try { siteSource(input); return true; } catch { return false; } }

/** First byte and full file size of a partial answer, or null when the header is absent or damaged. The size can stay unknown (*). */
export function contentRange(/** @type {string | null} */ value) {
  const match = /^\s*bytes\s+(\d{1,15})-(\d{1,15})\/(\d{1,15}|\*)\s*$/i.exec(value ?? "");
  if (!match) return null;
  const start = Number(match[1]), end = Number(match[2]), total = match[3] === "*" ? undefined : Number(match[3]);
  return end >= start && (total === undefined || end < total) ? { start, total } : null;
}

/** The version of a media file from its headers, or undefined. A weak etag does not promise equal bytes. @param {Headers} headers */
export function fileVersion(headers) { const etag = headers.get("etag"); return etag && !etag.startsWith("W/") ? etag : headers.get("last-modified") ?? undefined; }
/** Follows media redirects without downloading the media. Cookies go only to hosts that the shared policy allows. */
async function finalMediaUrl(/** @type {string} */ url, /** @type {SiteAuth | undefined} */ auth, /** @type {AbortSignal} */ signal, /** @type {FetchPage} */ fetchPage, /** @type {NonNullable<PageTools["cookieHeader"]>} */ cookieHeader, /** @type {() => void} */ onInsecure, /** @type {(url: string) => Promise<void>} */ guard) {
  // An address that came over the HTTP fallback is tried over HTTPS first again.
  let current = httpsUpgrade(url);
  const headersFor = async (/** @type {string} */ address) => {
    /** @type {Record<string, string>} */
    const headers = { range: "bytes=0-0", "user-agent": "Mozilla/5.0 Shravanam" };
    const cookie = auth && siteSessionAllowed(address, auth) ? await cookieHeader(address) : null;
    if (cookie) headers.cookie = cookie;
    return headers;
  };
  for (let redirects = 0; ; redirects++) {
    await guard(current);
    const attempt = await fetchWithHttpFallback(fetchPage, current, { signal, redirect: "manual" }, headersFor, onInsecure);
    const response = attempt.response;
    current = attempt.url;
    await response.body?.cancel().catch(() => {});
    if (response.status >= 300 && response.status < 400) {
      const next = mediaRedirect(current, response.headers.get("location"));
      if (!next || redirects >= siteFetchPolicy.maxRedirects) throw failure("network", url);
      current = next; continue;
    }
    if (response.status === 401 || response.status === 403) throw failure(auth === "site-session" ? "auth" : "network", url);
    if (!response.ok) throw failure("network", url);
    // formatId names this version of the file in the shared stream cache (media-cache.js), so parts of two versions are never joined.
    return { url: current, size: contentRange(response.headers.get("content-range"))?.total, formatId: createHash("sha256").update(fileVersion(response.headers) ?? "").digest("hex").slice(0, 16), extension: siteMediaExtension(current, response.headers.get("content-type")) };
  }
}

/**
 * Reads the recording page and returns a stream for mpv, with the parsed page facts for library materials.
 * dependencies.fallback is given only for a link that the person pasted or chose to download: when the generic
 * provider finds no media on an unknown site, it asks installed yt-dlp once. Subscriptions never pass it.
 * dependencies.typed is false for a link that came from a feed: then also the link itself must not be a local address.
 * @param {SiteSource} source @param {AbortSignal} [signal] @param {PageTools} [dependencies] @returns {Promise<SiteStream>}
 */
export async function resolveSite(source, signal, dependencies = {}) {
  const fetchPage = dependencies.fetch ?? fetch, cookieHeader = dependencies.cookieHeader ?? (async (/** @type {string} */ address) => siteSessionHeader(address));
  const abort = signal ? AbortSignal.any([signal, AbortSignal.timeout(siteFetchPolicy.timeoutMs)]) : AbortSignal.timeout(siteFetchPolicy.timeoutMs);
  let media = { url: source.url, auth: source.auth }, insecure = false;
  /** @type {ReturnType<typeof siteMediaFromPage> | null} */
  let found = null;
  const guard = localAddressGuard(dependencies.typed !== false, dependencies.lookup);
  const onInsecure = () => { insecure = true; };
  try {
    if (!source.direct) {
      const page = await fetchSitePage(source.url, source.auth, abort, { fetch: fetchPage, cookieHeader, allowMedia: true, onInsecure, guard });
      if (typeof page === "string") {
        try { found = siteMediaFromPage(source, page); media = found.media; }
        catch (error) {
          if (!(error instanceof SiteMediaError) || error.code !== "missing" || source.provider !== "generic" || !dependencies.fallback) throw error;
          let stream;
          try { stream = await dependencies.fallback(source.url, signal); }
          catch (problem) { if (signal?.aborted) throw problem; throw failure("missing", source.url); }
          await guard(stream.url);
          return { url: stream.url, title: stream.title || hostName(source.url), headers: stream.headers, duration: stream.duration, mediaType: stream.mediaType ?? "audio", extension: stream.extension, site: null, ...(stream.list ? { list: true } : {}) };
        }
      }
      else media = { url: page.media, auth: source.auth };
    }
    const { url, size, formatId, extension } = await finalMediaUrl(media.url, media.auth, abort, fetchPage, cookieHeader, onInsecure, guard);
    const cookie = siteSessionAllowed(url, media.auth) ? await cookieHeader(url) : null;
    const title = found?.title ?? decodeURIComponent(url.split(/[?#]/)[0].split("/").pop() || hostName(url)).slice(0, 4096);
    return { url, title, headers: cookie ? [`Cookie: ${cookie}`] : [], description: found?.description, duration: found?.duration, mediaType: found?.mediaType ?? source.mediaType, site: found, insecure: insecure || url.startsWith("http:"), ...(extension ? { extension } : {}), ...(size ? { size, formatId } : {}) };
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error instanceof SiteMediaError) throw failure(error.code, source.url);
    const { code, name } = errorFacts(error);
    if (code?.startsWith("site-")) throw error;
    throw failure(code === "network" || name === "TimeoutError" || error instanceof TypeError ? "network" : "format", source.url);
  }
}
