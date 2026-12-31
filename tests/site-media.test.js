import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveSite, siteSource } from "../desktop/site-media.js";
import { resolveSiteFallback } from "../desktop/youtube.js";
import { sourceFailure } from "../src/sources.ts";

const fixture = name => readFileSync(join(import.meta.dir, "fixtures", "sites", name), "utf8").replace(/\r\n/g, "\n");
const guest = fixture("audioveda-item-guest.html");
const signedIn = guest.replace("href=\"/audios/auth\"", "href=\"/files/talk.mp3\"").replace(/<div class="coolalert">[\s\S]*?<\/div>/, "");

/** Fake network: answers by address and records which addresses received a cookie. */
function network(routes) {
  const cookies = [];
  const fetch = async (url, options) => {
    if (options.headers.cookie) cookies.push(url);
    const route = routes[url];
    if (!route) return new Response("missing", { status: 404 });
    return new Response(route.body ?? "", { status: route.status ?? 200, headers: route.headers ?? { "content-type": "text/html; charset=utf-8" } });
  };
  return { fetch, cookies, cookieHeader: async () => "_session=abc", lookup: async () => [] };
}

test("site links get stable private keys and YouTube stays separate", () => {
  const source = siteSource("https://www.audioveda.ru/audios/1762/");
  expect(source).toMatchObject({ provider: "audioveda", url: "https://audioveda.ru/audios/1762", auth: "site-session", site: true });
  expect(source.id).toMatch(/^[a-f0-9]{64}$/);
  expect(siteSource("https://audioveda.ru/audios/1762").id).toBe(source.id);
  expect(siteSource("https://example.org/show/episode-1.mp3")).toMatchObject({ provider: "generic", direct: true, mediaType: "audio" });
  expect(() => siteSource("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toThrow();
  expect(siteSource("http://example.org/a.mp3")).toMatchObject({ url: "https://example.org/a.mp3", direct: true });
  expect(siteSource("http://audioveda.ru/audios/1762").id).toBe(source.id);
  expect(() => siteSource("ftp://example.org/a.mp3")).toThrow();
});

test("a signed-in audioveda page plays with cookies on its own host only", async () => {
  const fake = network({
    "https://audioveda.ru/audios/1762": { body: signedIn },
    "https://audioveda.ru/files/talk.mp3": { status: 302, headers: { location: "https://cdn.example.net/talk.mp3?token=1" } },
    "https://cdn.example.net/talk.mp3?token=1": { status: 206, headers: { "content-type": "audio/mpeg" } },
  });
  const stream = await resolveSite(siteSource("https://audioveda.ru/audios/1762"), undefined, fake);
  expect(stream.url).toBe("https://cdn.example.net/talk.mp3?token=1");
  expect(stream.headers).toEqual([]);
  expect(stream.site.item.transcript.cues.length).toBeGreaterThan(0);
  expect(fake.cookies.every(url => url.startsWith("https://audioveda.ru/"))).toBe(true);
  expect(fake.cookies.length).toBe(2);
});

test("media on the site host keeps the cookie for the player", async () => {
  const fake = network({ "https://audioveda.ru/audios/1762": { body: signedIn }, "https://audioveda.ru/files/talk.mp3": { status: 206, headers: { "content-type": "audio/mpeg" } } });
  const stream = await resolveSite(siteSource("https://audioveda.ru/audios/1762"), undefined, fake);
  expect(stream.headers).toEqual(["Cookie: _session=abc"]);
});

test("a guest page asks to sign in in Browser", async () => {
  const fake = network({ "https://audioveda.ru/audios/1762": { body: guest } });
  await expect(resolveSite(siteSource("https://audioveda.ru/audios/1762"), undefined, fake)).rejects.toMatchObject({ code: "site-auth", mediaName: "audioveda.ru" });
});

test("generic links: direct files, tracking addresses and pages without media", async () => {
  const fake = network({
    "https://example.org/show/episode-1.mp3": { status: 206, headers: { "content-type": "audio/mpeg" } },
    "https://tracker.example.org/e/42": { status: 200, headers: { "content-type": "audio/mpeg" } },
    "https://example.org/empty": { body: "<html><title>Nothing</title></html>" },
  });
  expect((await resolveSite(siteSource("https://example.org/show/episode-1.mp3"), undefined, fake)).url).toBe("https://example.org/show/episode-1.mp3");
  expect((await resolveSite(siteSource("https://tracker.example.org/e/42"), undefined, fake)).url).toBe("https://tracker.example.org/e/42");
  await expect(resolveSite(siteSource("https://example.org/empty"), undefined, fake)).rejects.toMatchObject({ code: "site-missing" });
  expect(fake.cookies).toEqual([]);
});

test("yt-dlp is the last attempt only when the caller allows it, never for a configured site", async () => {
  const fake = network({ "https://example.org/empty": { body: "<html><title>Nothing</title></html>" }, "https://audioveda.ru/audios/1762": { body: signedIn.replace(/<a[^>]*id="download_link"[^>]*>[\s\S]*?<\/a>/, "") } });
  const asked = [];
  const fallback = async url => { asked.push(url); return { url: "https://media.example.org/a.m4a", headers: ["User-Agent: test"], title: "Episode", mediaType: "audio", extension: "m4a" }; };
  const stream = await resolveSite(siteSource("https://example.org/empty"), undefined, { ...fake, fallback });
  expect(stream).toMatchObject({ url: "https://media.example.org/a.m4a", headers: ["User-Agent: test"], title: "Episode", extension: "m4a", site: null });
  await expect(resolveSite(siteSource("https://audioveda.ru/audios/1762"), undefined, { ...fake, fallback })).rejects.toMatchObject({ code: "site-missing" });
  expect(asked).toEqual(["https://example.org/empty"]);
  await expect(resolveSite(siteSource("https://example.org/empty"), undefined, { ...fake, fallback: async () => { throw new Error("no media"); } })).rejects.toMatchObject({ code: "site-missing" });
});

test("the yt-dlp site fallback sends no cookies and keeps only safe stream facts", async () => {
  let args;
  const output = JSON.stringify({ title: "Talk", duration: 61, url: "https://media.example.org/a.mp3", ext: "mp3", acodec: "mp3", vcodec: "none", http_headers: { "User-Agent": "UA", Cookie: "secret=1" } });
  const stream = await resolveSiteFallback("https://example.org/talk", undefined, { findDownloader: async () => "yt-dlp", arguments: () => ["--ignore-config"], execFile: (file, values, options, done) => { args = values; done(null, output); } });
  expect(args.slice(-2)).toEqual(["--", "https://example.org/talk"]);
  expect(args.some(value => /cookie/i.test(value))).toBe(false);
  expect(stream).toEqual({ url: "https://media.example.org/a.mp3", headers: ["User-Agent: UA"], title: "Talk", duration: 61, mediaType: "audio", extension: "mp3" });
  await expect(resolveSiteFallback("https://example.org/list", undefined, { findDownloader: async () => "yt-dlp", arguments: () => [], execFile: (file, values, options, done) => done(null, JSON.stringify({ _type: "playlist" })) })).rejects.toThrow();
});

test("a site that gives only a list of parts plays, and its stream is marked", async () => {
  let args;
  const output = JSON.stringify({ title: "Track", duration: 216, url: "https://media.example.org/track/playlist.m3u8", protocol: "m3u8_native", ext: "m4a", acodec: "mp4a.40.2", vcodec: "none" });
  const fallback = (url, signal) => resolveSiteFallback(url, signal, { findDownloader: async () => "yt-dlp", arguments: () => [], execFile: (file, values, options, done) => { args = values; done(null, output); } });
  const stream = await resolveSite(siteSource("https://example.org/empty"), undefined, { ...network({ "https://example.org/empty": { body: "<html><title>Nothing</title></html>" } }), fallback });
  expect(stream).toMatchObject({ url: "https://media.example.org/track/playlist.m3u8", list: true, mediaType: "audio" });
  // A usual file is still the first choice.
  expect(args[args.indexOf("-f") + 1]).toStartWith("bestaudio[protocol=https]/best[protocol=https]/");
});

test("a failed site download says what to do", () => {
  expect(sourceFailure(Object.assign(new Error("Site recording failed: auth"), { code: "site-auth", mediaName: "audioveda.ru" }))).toContain("Откройте audioveda.ru в Browser, войдите на сайт");
  expect(sourceFailure({ code: "site-network", name: "example.org" })).toContain("Cannot read example.org");
});

/** Fake network where HTTPS does not connect for the given hosts, as for a site without a certificate. */
function plainOnly(routes, hosts) {
  const fake = network(routes), requests = [];
  const inner = fake.fetch;
  fake.fetch = async (url, options) => {
    requests.push(url);
    if (hosts.some(host => url.startsWith(`https://${host}/`))) throw new TypeError("TLS connection failed");
    return inner(url, options);
  };
  fake.requests = requests;
  return fake;
}

test("a site without working HTTPS plays over HTTP, without cookies, and says so", async () => {
  const fake = plainOnly({ "http://audioveda.ru/audios/1762": { body: signedIn }, "http://audioveda.ru/files/talk.mp3": { status: 206, headers: { "content-type": "audio/mpeg" } } }, ["audioveda.ru"]);
  const stream = await resolveSite(siteSource("https://audioveda.ru/audios/1762"), undefined, fake);
  expect(stream.url).toBe("http://audioveda.ru/files/talk.mp3");
  expect(stream.insecure).toBe(true);
  expect(stream.headers).toEqual([]);
  expect(fake.cookies).toEqual([]);
  // HTTPS is always tried first.
  expect(fake.requests.slice(0, 2)).toEqual(["https://audioveda.ru/audios/1762", "http://audioveda.ru/audios/1762"]);
  expect(fake.requests).toContain("https://audioveda.ru/files/talk.mp3");
});

test("an HTTP answer such as 404 does not fall back to HTTP", async () => {
  const fake = network({ "http://example.org/show/page": { body: "<audio src=\"/a.mp3\"></audio>" } });
  await expect(resolveSite(siteSource("https://example.org/show/page"), undefined, fake)).rejects.toMatchObject({ code: "site-format" });
});

test("a working HTTPS site is not marked insecure", async () => {
  const fake = network({ "https://audioveda.ru/audios/1762": { body: signedIn }, "https://audioveda.ru/files/talk.mp3": { status: 206, headers: { "content-type": "audio/mpeg" } } });
  expect((await resolveSite(siteSource("https://audioveda.ru/audios/1762"), undefined, fake)).insecure).toBe(false);
});