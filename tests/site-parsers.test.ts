import { expect, test } from "bun:test";
import { parseHtml, selectAll, textOf } from "../src/sites/html";
import { absoluteUrl, pageContext, extractField, parseClock, parseDuration } from "../src/sites/extract";
import { checkSiteConfig, configProvider, parseSiteItem, SiteConfigError, siteConfigErrorText } from "../src/sites/config";

const config = checkSiteConfig({
  format: 1, id: "lectures", name: "Lectures", hosts: ["lectures.example"], auth: "none",
  item: { path: "^/talks/(\\d+)$", title: ["jsonld:name", "og:title"], author: "jsonld:author.name", duration: "jsonld:duration", cover: "og:image", description: "css:.about", album: "jsonld:isPartOf.name", media: ["css:audio source@src", "css:a.download@href"], loginRequired: "css:.guest", transcript: { cue: "#text p", time: "span.time", language: "ru" } },
  collection: { path: "^/series/(\\d+)$", title: "css:h1", items: ".list a[href^='/talks/']" },
});
const item = `<!doctype html><html><head><title>x</title>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"AudioObject","name":"First &amp; talk","author":{"@type":"Person","name":" Speaker "},"duration":"PT1H8M29S","isPartOf":{"name":"Series"}}</script>
<script type="application/ld+json">{ broken</script>
<meta property="og:title" content="Fallback"><meta property="og:image" content="http://lectures.example/cover.png">
</head><body><div class="about">Line one<br>line&nbsp;two</div><p>para<div class="guest">Sign in to listen</div>
<a class="download" href="/auth">Download</a>
<div id="text"><h2>Heading</h2><p><span class="time">00:00:17</span> First words.</p><p><span class="time">00:01:19</span> Second <em>part</em>.</p><p>No time here.</p></div>
</body></html>`;

test("html reader handles entities, void tags, raw text and selectors", () => {
  const root = parseHtml(`<ul><li class="a b">one<li data-x="y z">two &#x41;&#66;&lt;</ul><script>if (a < b) "</p>"</script><img src=x alt='q'>`);
  expect(selectAll(root, "li").map(node => textOf(node))).toEqual(["one", "two AB<"]);
  expect(selectAll(root, "ul > li.a.b").length).toBe(1);
  expect(selectAll(root, "[data-x~=z], img[alt=q]").map(node => node.tag)).toEqual(["li", "img"]);
  expect(selectAll(root, "li[data-x^=y]").length).toBe(1);
  expect(() => selectAll(root, "li >")).toThrow();
  expect(() => selectAll(root, "li:hover")).toThrow();
});

test("field sources read JSON-LD, meta, css and regex with fallbacks", () => {
  const page = pageContext(item, "https://lectures.example/talks/5");
  expect(extractField(page, "jsonld:name")).toBe("First & talk");
  expect(extractField(page, ["jsonld:missing", "og:title"])).toBe("Fallback");
  expect(extractField(page, "css:.about")).toBe("Line one\nline two");
  expect(extractField(page, "css:a.download@href")).toBe("/auth");
  expect(extractField(page, "regex:cover\\.(\\w+)")).toBe("png");
  expect(parseDuration("PT1H8M29S")).toBe(4109); expect(parseDuration("01:08:29")).toBe(4109); expect(parseDuration("bad")).toBeUndefined();
  expect(parseClock("00:01:19")).toBe(79); expect(parseClock("1:99")).toBeNull();
  expect(absoluteUrl("http://lectures.example/a.mp3", "https://lectures.example/talks/5")).toBe("https://lectures.example/a.mp3");
  expect(absoluteUrl("http://other.example:80/a.mp3", "https://lectures.example/talks/5")).toBe("https://other.example/a.mp3");
  expect(absoluteUrl("http://other.example:8080/a.mp3", "https://lectures.example/talks/5")).toBeNull();
  expect(absoluteUrl("ftp://other.example/a.mp3", "https://lectures.example/talks/5")).toBeNull();
  expect(absoluteUrl("../x/./y.mp3?a=1#t", "https://lectures.example/talks/5")).toBe("https://lectures.example/x/y.mp3?a=1");
  expect(absoluteUrl("https://user:pw@lectures.example/a", "https://lectures.example/")).toBeNull();
});

test("config item parsing finds metadata, guest state and a timed transcript", () => {
  const parsed = parseSiteItem(config, item, "http://www.lectures.example/talks/5/");
  expect(parsed).toMatchObject({ provider: "lectures", url: "https://lectures.example/talks/5", externalId: "5", title: "First & talk", author: "Speaker", duration: 4109, album: "Series", cover: "https://lectures.example/cover.png", mediaType: "audio" });
  expect(parsed.media).toEqual({ url: "https://lectures.example/auth", auth: "none" });
  expect(parsed.transcript).toEqual({ language: "ru", cues: [{ start: 17, end: 79, text: "First words." }, { start: 79, end: 4109, text: "Second part." }] });
  const guest = parseSiteItem({ ...config, item: { ...config.item, media: "css:audio@src" } }, item, "https://lectures.example/talks/5");
  expect(guest.media).toBeNull(); expect(guest.loginRequired).toBe(true);
  expect(() => parseSiteItem(config, item, "https://lectures.example/other/5")).toThrow();
});

test("config collections become ordered feed pages", () => {
  const provider = configProvider(config);
  const address = provider.feedAddress("https://lectures.example/series/7?page=2")!;
  expect(address).toEqual({ url: "https://lectures.example/series/7", kind: "playlist", externalId: "7" });
  expect(provider.feedAddress("https://lectures.example/talks/7")).toBeNull();
  expect(provider.itemUrl("https://lectures.example/talks/7")).toBe("https://lectures.example/talks/7");
  expect(provider.feedRequest(address, 0)).toEqual({ type: "http", url: address.url, auth: "none" });
  const links = Array.from({ length: 150 }, (_, idx) => `<a href="/talks/${idx + 1}" title="Talk ${idx + 1}">x</a>`).join("") + `<a href="/talks/1">dup</a><a href="https://evil.example/talks/9">no</a>`;
  const html = `<h1>Series</h1><div class="list">${links}</div><a href="/talks/999">outside list</a>`;
  const first = provider.parseFeedPage(html, address, 0);
  expect(first).toMatchObject({ title: "Series", count: 100, total: 150, nextOffset: 100 });
  expect(first.items[0]).toEqual({ url: "https://lectures.example/talks/1", title: "Talk 1", index: 1 });
  const second = provider.parseFeedPage(html, address, 100);
  expect(second.items.length).toBe(50); expect(second.nextOffset).toBeNull(); expect(second.items[49].index).toBe(150);
});

test("config validation names the field and the accepted form", () => {
  const base = { format: 1, id: "lectures", name: "Lectures", hosts: ["lectures.example"], auth: "none", item: { path: "^/t/(\\d+)$", title: "og:title" } };
  expect(checkSiteConfig(JSON.stringify(base)).id).toBe("lectures");
  const problems: [unknown, string][] = [
    [{ ...base, id: "youtube" }, "id"], [{ ...base, hosts: ["www.lectures.example"] }, "hosts"], [{ ...base, hosts: ["youtube.com"] }, "hosts"], [{ ...base, auth: "password" }, "auth"],
    [{ ...base, item: { ...base.item, path: "/t" } }, "item.path"], [{ ...base, item: { ...base.item, title: "xpath://h1" } }, "item.title"], [{ ...base, script: "x" }, "script"],
    [{ ...base, collection: { path: "^/s$", title: "css:h1", items: "a:hover" } }, "collection.items"], ["{", ""],
  ];
  for (const [value, field] of problems) {
    let error: unknown; try { checkSiteConfig(value); } catch (caught) { error = caught; }
    expect(error).toBeInstanceOf(SiteConfigError); expect((error as SiteConfigError).field).toBe(field);
  }
  expect(siteConfigErrorText(new SiteConfigError("item.path", "x"), true)).toContain("item.path");
});
