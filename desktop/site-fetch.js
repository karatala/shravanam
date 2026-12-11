import { siteCharset, siteFetchPolicy, siteRedirect, siteSessionAllowed } from "../src/sites/fetch-policy.ts";
import { siteSessionHeader } from "./site-sessions.js";
import { mediaContentType } from "../src/sites/resolve.ts";

/**
 * Reads one site page for the shared parsers. Shared TypeScript owns limits, redirects and cookie eligibility.
 * cookieHeader(url) supplies the built-in browser cookies; it is called only for site-session hosts.
 */
export async function fetchSitePage(url, auth, signal, dependencies = {}) {
  const fetchPage = dependencies.fetch ?? fetch, cookieHeader = dependencies.cookieHeader ?? (async address => siteSessionHeader(address));
  const abort = signal ? AbortSignal.any([signal, AbortSignal.timeout(siteFetchPolicy.timeoutMs)]) : AbortSignal.timeout(siteFetchPolicy.timeoutMs);
  let current = url;
  for (let redirects = 0; ; redirects++) {
    const headers = { accept: siteFetchPolicy.accept, "user-agent": "Mozilla/5.0 Shravanam" };
    const cookie = siteSessionAllowed(current, auth) ? await cookieHeader(current) : null;
    if (cookie) headers.cookie = cookie;
    const response = await fetchPage(current, { signal: abort, redirect: "manual", headers });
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
    const reader = response.body.getReader(), chunks = [];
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
