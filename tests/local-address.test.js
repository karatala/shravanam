import { expect, test } from "bun:test";
import { resolveSite, siteSource } from "../desktop/site-media.js";
import { fetchSitePage } from "../desktop/site-fetch.js";
import { localHost, localIp } from "../src/sites/local-address.ts";
import { absoluteUrl } from "../src/sites/extract.ts";
import { genericPageMedia, genericProvider } from "../src/sites/generic.ts";
import { mediaRedirect, siteRedirect } from "../src/sites/fetch-policy.ts";
import { applyFeedPage, parseFeedPage, typedRecordingUrl } from "../src/source-feeds.ts";

const media = { status: 206, headers: { "content-type": "audio/mpeg" } };
/** Fake network with its own name server; requests records every address that was really contacted. */
function network(routes, names = {}) {
  const requests = [];
  return {
    requests,
    fetch: async url => { requests.push(url); const route = routes[url]; return new Response(route?.body ?? "", { status: route?.status ?? (route ? 200 : 404), headers: route?.headers ?? { "content-type": "text/html" } }); },
    lookup: async host => (names[host] ?? ["93.184.216.34"]).map(address => ({ address })),
    cookieHeader: async () => null,
  };
}

test("addresses of this device and of local networks are recognised in every written form", () => {
  for (const address of ["127.0.0.1", "127.8.9.1", "0.0.0.0", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "100.127.255.255", "127.1", "2130706433", "0x7f000001", "0x7f.1", "0300.0250.1.1", "192.168.257", "999.1.1.1", "1.2.3.4.5",
    "::1", "::", "[::1]", "fe80::1%eth0", "febf::1", "fc00::1", "fd12:3456::1", "::ffff:192.168.1.1", "::ffff:c0a8:101", "0:0:0:0:0:ffff:7f00:1", "64:ff9b::10.0.0.1", "2002:c0a8:0101::1", "bad::address::1"]) expect([address, localIp(address)]).toEqual([address, true]);
  for (const address of ["8.8.8.8", "172.15.0.1", "172.32.0.1", "192.169.1.1", "100.63.0.1", "100.128.0.1", "169.253.1.1", "2606:4700::6810:179a", "::ffff:8.8.8.8", "2002:0808:0808::1"]) expect([address, localIp(address)]).toEqual([address, false]);
  for (const host of ["localhost", "app.localhost", "router", "nas.local", "media.lan", "x.internal", "box.home.arpa", "192.168.1.1", "0x7f.1"]) expect([host, localHost(host)]).toEqual([host, true]);
  for (const host of ["example.org", "lan.example.org", "10.example.org", "localhost.example.org"]) expect([host, localHost(host)]).toEqual([host, false]);
});

test("pages, feeds and redirects cannot name a local address, but a local page can name itself", () => {
  for (const value of ["http://192.168.1.1/a.mp3", "https://127.0.0.1/a.mp3", "//2130706433/a.mp3", "http://router/a.mp3"]) expect(absoluteUrl(value, "https://example.org/feed.xml")).toBeNull();
  expect(absoluteUrl("/a.mp3", "https://192.168.1.20/feed.xml")).toBe("https://192.168.1.20/a.mp3");
  expect(absoluteUrl("https://192.168.1.1/a.mp3", "https://192.168.1.20/feed.xml")).toBeNull();
  expect(mediaRedirect("https://example.org/a.mp3", "http://10.0.0.1/reboot")).toBeNull();
  expect(siteRedirect("https://example.org/feed.xml", "http://10.0.0.1/reboot")).toBeNull();
  expect(genericPageMedia('<audio src="http://192.168.1.1/reboot.mp3"></audio><audio src="/good.mp3"></audio>', "https://example.org/page").url).toBe("https://example.org/good.mp3");
  const feed = '<rss><channel><title>Feed</title><item><title>Bad</title><enclosure url="http://192.168.1.1/reboot" type="audio/mpeg"/></item><item><title>Good</title><enclosure url="https://cdn.example.org/1.mp3"/></item></channel></rss>';
  expect(genericProvider.parseFeedPage(feed, genericProvider.feedAddress("https://example.org/feed.xml"), 0).items.map(item => item.url)).toEqual(["https://cdn.example.org/1.mp3"]);
});

test("a public name that leads to the local network is refused for page content, redirects and feed links", async () => {
  const names = { "evil.example": ["93.184.216.34", "192.168.1.1"], "six.example": ["::ffff:10.0.0.1"] };
  const page = network({ "https://example.org/page": { body: '<audio src="https://evil.example/reboot.mp3"></audio>' } }, names);
  await expect(resolveSite(siteSource("https://example.org/page"), undefined, page)).rejects.toMatchObject({ code: "site-local", mediaName: "evil.example" });
  expect(page.requests).toEqual(["https://example.org/page"]);
  const hop = network({ "https://example.org/a.mp3": { status: 302, headers: { location: "https://b.example/a.mp3" } }, "https://b.example/a.mp3": { status: 302, headers: { location: "https://six.example/a.mp3" } } }, names);
  await expect(resolveSite(siteSource("https://example.org/a.mp3"), undefined, hop)).rejects.toMatchObject({ code: "site-local" });
  expect(hop.requests).toEqual(["https://example.org/a.mp3", "https://b.example/a.mp3"]);
  const feedPage = network({ "https://example.org/feed.xml": { status: 302, headers: { location: "https://evil.example/feed.xml" } } }, names);
  await expect(fetchSitePage("https://example.org/feed.xml", "none", undefined, feedPage)).rejects.toMatchObject({ code: "site-local" });
  const item = network({ "https://evil.example/1.mp3": media }, names);
  await expect(resolveSite(siteSource("https://evil.example/1.mp3"), undefined, { ...item, typed: false })).rejects.toMatchObject({ code: "site-local" });
  expect(item.requests).toEqual([]);
  const extracted = network({ "https://example.org/page": { body: "<p>nothing</p>" } }, names);
  await expect(resolveSite(siteSource("https://example.org/page"), undefined, { ...extracted, fallback: async () => ({ url: "https://127.0.0.1/a.mp3", headers: [] }) })).rejects.toMatchObject({ code: "site-local" });
});

test("an address that the person entered may be local, and only its own host stays allowed", async () => {
  const local = network({ "https://192.168.1.20/a.mp3": media, "https://nas.example/page": { body: '<audio src="/a.mp3"></audio>' }, "https://nas.example/a.mp3": media, "https://nas.example/bad": { body: '<audio src="https://other.example/a.mp3"></audio>' } }, { "nas.example": ["192.168.1.20"], "other.example": ["192.168.1.1"] });
  expect((await resolveSite(siteSource("http://192.168.1.20/a.mp3"), undefined, local)).url).toBe("https://192.168.1.20/a.mp3");
  expect((await resolveSite(siteSource("https://nas.example/page"), undefined, local)).url).toBe("https://nas.example/a.mp3");
  await expect(resolveSite(siteSource("https://nas.example/bad"), undefined, local)).rejects.toMatchObject({ code: "site-local" });
});

test("recordings of a feed are not treated as typed, except on the local device that serves the feed", () => {
  const page = (url, item) => parseFeedPage(`<rss><channel><title>Feed</title><item><title>One</title><enclosure url="${item}" type="audio/mpeg"/></item></channel></rss>`, url, 0);
  const empty = { schemaVersion: 1, records: [] };
  const remote = applyFeedPage(empty, page("https://example.org/feed.xml", "https://example.org/1.mp3"), null, null, 1).library;
  expect(typedRecordingUrl(remote, "https://example.org/1.mp3")).toBe(false);
  expect(typedRecordingUrl(remote, "https://example.org/2.mp3")).toBe(true);
  const home = applyFeedPage(empty, page("https://192.168.1.20/feed.xml", "https://192.168.1.20/1.mp3"), null, null, 1).library;
  expect(typedRecordingUrl(home, "https://192.168.1.20/1.mp3")).toBe(true);
});