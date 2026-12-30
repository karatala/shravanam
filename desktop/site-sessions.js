import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomic } from "@karatala/karatala-ts/atomic-write";
import { activeSiteConfigs } from "../src/sites/index.ts";
import { siteSessionAllowed } from "../src/sites/fetch-policy.ts";
import { errorFacts } from "./error-facts.js";

/**
 * Site sign-in for configured sites with auth "site-session". The source browser keeps its own cookies; this owner copies
 * only the cookies of those hosts into private site-sessions.json so subscriptions can read pages while the browser is closed.
 * Values never reach logs, snapshots, library archives or exports.
 */
let /** @type {{ header: (url: string) => string | null } | null} */ current = null;
const validCookie = (/** @type {any} */ cookie) => cookie && typeof cookie.name === "string" && typeof cookie.value === "string" && /^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,256}$/.test(cookie.name) && cookie.value.length <= 4096 && !/[;\r\n\0]/.test(cookie.value);
const sessionHosts = () => activeSiteConfigs().filter(config => config.auth === "site-session").flatMap(config => config.hosts);

/** @type {Map<string, ReturnType<typeof createSiteSessions>>} */
const stores = new Map();
/** One store per profile, shared by subscriptions and the source browser. */
export function siteSessionStore(/** @type {string} */ profile) {
  if (!stores.has(profile)) stores.set(profile, createSiteSessions(profile));
  return /** @type {ReturnType<typeof createSiteSessions>} */ (stores.get(profile));
}
async function createSiteSessions(/** @type {string} */ profile) {
  const path = join(profile, "site-sessions.json");
  /** @type {Record<string, any[]>} */
  let hosts = {};
  try { const saved = JSON.parse(await readFile(path, "utf8")); if (saved && typeof saved === "object" && !Array.isArray(saved)) hosts = saved; }
  catch (error) { if (errorFacts(error).code !== "ENOENT") console.error("Cannot read saved site sign-in; sign in again in the browser"); }
  let writes = Promise.resolve(), capturedAt = 0;
  const store = {
    /** Copies the current browser cookies of site-session hosts. Unrelated sites are never read. */
    capture(/** @type {{ getCookies?: (url: string) => any[] } | null | undefined} */ page, force = false) {
      if (!page?.getCookies || !force && Date.now() - capturedAt < 10000) return;
      capturedAt = Date.now();
      /** @type {Record<string, any[]>} */
      const next = {};
      for (const host of sessionHosts()) {
        try { next[host] = page.getCookies(`https://${host}/`).filter(validCookie).slice(0, 64).map(({ name, value, domain, path, secure }) => ({ name, value, domain: domain ?? host, path: path ?? "/", secure: secure !== false })); }
        catch { next[host] = hosts[host] ?? []; }
      }
      if (JSON.stringify(next) === JSON.stringify(hosts)) return;
      hosts = next;
      writes = writes.then(async () => {
        await mkdir(profile, { recursive: true, mode: 0o700 });
        await writeFileAtomic(path, JSON.stringify(hosts));
      }).catch(() => console.error("Cannot save site sign-in; it stays available until the app closes"));
    },
    /** Cookie header for one site-session request, or null. */
    header(/** @type {string} */ url) {
      if (!siteSessionAllowed(url, "site-session")) return null;
      const match = /^https:\/\/([^/?#]+)(\/[^?#]*)?/i.exec(url);
      if (!match) return null;
      const host = match[1].toLowerCase(), requestPath = match[2] || "/";
      const pairs = new Map();
      for (const [owner, cookies] of Object.entries(hosts)) {
        if (!sessionHosts().includes(owner) || !Array.isArray(cookies)) continue;
        for (const cookie of cookies) {
          const domain = String(cookie.domain ?? owner).replace(/^\./, "").toLowerCase();
          if (!validCookie(cookie) || host !== domain && !host.endsWith("." + domain) || !requestPath.startsWith(cookie.path ?? "/")) continue;
          pairs.set(cookie.name, cookie.value);
        }
      }
      return pairs.size ? [...pairs].map(([name, value]) => `${name}=${value}`).join("; ") : null;
    },
    flush: () => writes,
  };
  current = store;
  return store;
}
/** Cookie header from the host's session store, for shared page reads. */
export const siteSessionHeader = (/** @type {string} */ url) => current?.header(url) ?? null;
