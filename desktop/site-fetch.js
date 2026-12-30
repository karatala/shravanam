import { lookup as systemLookup } from "node:dns/promises";
import { siteCharset, siteFetchPolicy, siteRedirect, siteSessionAllowed } from "../src/sites/fetch-policy.ts";
import { siteSessionHeader } from "./site-sessions.js";
import { mediaContentType } from "../src/sites/resolve.ts";
import { httpFallback } from "../src/sites/https.ts";
import { localHost, localIp } from "../src/sites/local-address.ts";
/** @import { FetchPage, NameLookup, PageTools } from "./types.d.ts" */
/** @import { SiteAuth } from "../src/sites/provider.ts" */

/**
 * A check to run before each request of one operation. It refuses an address of this device or the local network, also when a
 * public name resolves to one. typed means that the person entered the first address: that host may be local, and then only
 * that host stays allowed for the next requests. The name is resolved again for the request itself, so a name server that
 * changes its answer between the two is not covered.
 * @param {boolean} typed @param {NameLookup} [lookup]
 */
export function localAddressGuard(typed, lookup = host => systemLookup(host, { all: true })) {
  let first = true, /** @type {string | null} */ trusted = null;
  return async (/** @type {string} */ url) => {
    const host = new URL(url).hostname, opening = first;
    first = false;
    if (host === trusted) return;
    // A name that does not resolve fails in the request with its own network error.
    const local = localHost(host) || (await lookup(host).catch(() => [])).some(entry => localIp(entry.address));
    if (!local) return;
    if (typed && opening) { trusted = host; return; }
    throw Object.assign(new Error("The address belongs to the local network"), { code: "site-local", mediaName: host });
  };
}

/**
 * One request that tries the https:// address first. Only when it cannot connect at all (refused, TLS error) and the
 * whole operation is not cancelled, the same address is tried once over plain http://, and onInsecure is called.
 * Build headers per address: siteSessionAllowed refuses http://, so cookies never go over HTTP.
 * @param {FetchPage} fetchPage @param {string} url @param {RequestInit} options @param {(url: string) => Promise<Record<string, string>>} headersFor @param {() => void} [onInsecure]
 */
export async function fetchWithHttpFallback(fetchPage, url, options, headersFor, onInsecure) {
  try { return { response: await fetchPage(url, { ...options, headers: await headersFor(url) }), url }; }
  catch (error) {
    const plain = httpFallback(url);
    if (options.signal?.aborted || !plain) throw error;
    const response = await fetchPage(plain, { ...options, headers: await headersFor(plain) });
    onInsecure?.();
    return { response, url: plain };
  }
}

/**
 * Reads one site page for the shared parsers. Shared TypeScript owns limits, redirects and cookie eligibility.
 * cookieHeader(url) supplies the built-in browser cookies; it is called only for site-session hosts.
 * @param {string} url @param {SiteAuth} [auth] @param {AbortSignal} [signal] @param {PageTools} [dependencies]
 */
export async function fetchSitePage(url, auth, signal, dependencies = {}) {
  const fetchPage = dependencies.fetch ?? fetch, cookieHeader = dependencies.cookieHeader ?? (async (/** @type {string} */ address) => siteSessionHeader(address));
  const abort = signal ? AbortSignal.any([signal, AbortSignal.timeout(siteFetchPolicy.timeoutMs)]) : AbortSignal.timeout(siteFetchPolicy.timeoutMs);
  const guard = dependencies.guard ?? localAddressGuard(true, dependencies.lookup);
  let current = url;
  const headersFor = async (/** @type {string} */ address) => {
    /** @type {Record<string, string>} */
    const headers = { accept: siteFetchPolicy.accept, "user-agent": "Mozilla/5.0 Shravanam" };
    const cookie = auth && siteSessionAllowed(address, auth) ? await cookieHeader(address) : null;
    if (cookie) headers.cookie = cookie;
    return headers;
  };
  for (let redirects = 0; ; redirects++) {
    await guard(current);
    const attempt = await fetchWithHttpFallback(fetchPage, current, { signal: abort, redirect: "manual" }, headersFor, dependencies.onInsecure);
    const response = attempt.response;
    current = attempt.url;
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => {});
      const next = siteRedirect(current, response.headers.get("location"));
      if (!next || redirects >= siteFetchPolicy.maxRedirects) throw Object.assign(new Error("The site redirected to another address"), { code: "network" });
      current = next; continue;
    }
    if (!response.ok) { await response.body?.cancel().catch(() => {}); throw Object.assign(new Error(`The site answered ${response.status}`), { code: response.status === 404 ? "format" : "network" }); }
    // A recording link can answer with the media itself, for example a feed enclosure behind a tracking address.
    if (dependencies.allowMedia && mediaContentType(response.headers.get("content-type"))) { await response.body?.cancel().catch(() => {}); return { media: current }; }
    if (Number(response.headers.get("content-length")) > siteFetchPolicy.maxBytes) { await response.body?.cancel().catch(() => {}); throw Object.assign(new Error("The page is too large"), { code: "format" }); }
    const reader = /** @type {ReadableStream<Uint8Array>} */ (response.body).getReader(), chunks = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > siteFetchPolicy.maxBytes) throw Object.assign(new Error("The page is too large"), { code: "format" });
        chunks.push(value);
      }
    } finally { await reader.cancel().catch(() => {}); }
    const bytes = Buffer.concat(chunks);
    return new TextDecoder(siteCharset(response.headers.get("content-type"), bytes.subarray(0, 2048).toString("latin1"))).decode(bytes);
  }
}
