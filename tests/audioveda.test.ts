import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { audiovedaConfig } from "../src/sites/builtin";
import { parseSiteItem } from "../src/sites/config";
import { importSiteMaterials, shouldAutoLoadSiteMaterials, siteItemUrl } from "../src/sites/materials";
import { siteRedirect, siteSessionAllowed, siteCharset } from "../src/sites/fetch-policy";
import { feedAddress, feedImportCommand, feedItemUrl, feedRequest, isCollectionLink, newFeedLocalState, sourceFeeds } from "../src/source-feeds";
import { sourceFeedPolicy, type FeedAction } from "../src/source-feed-engine";
import { defaultFeedSubscription } from "../src/source-feed-types";
import { androidSitePolicy, androidSourceFeeds } from "../src/android-source-feeds-runtime";
import type { Library } from "../src/data/model";
import { useSiteConfigs } from "../src/sites/index";
import { importSiteTexts, type SitePageTexts } from "../src/sites/materials";
import { validLibraryCommand } from "../src/library";
import { siteSource } from "../src/sites/resolve";

const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "sites", name), "utf8").replace(/\r\n/g, "\n");
const union = "https://audioveda.ru/unions/123";

test("Android saves the description and the transcript of the page that it read to play the recording", () => {
  const url = "https://audioveda.ru/audios/1762";
  const html = fixture("audioveda-item-guest.html").replace("href=\"/audios/auth\"", "href=\"/uploads/store/67e883cb63d44114048a29c7a73f974a.mp3\"").replace(/<div class="coolalert">[\s\S]*?<\/div>/, "");
  const page = JSON.parse(JSON.stringify(androidSitePolicy({ type: "media", source: siteSource(url)!, html }))) as SitePageTexts & { media: unknown };
  expect(page.media).toBeTruthy();
  const library: Library = { schemaVersion: 1, records: [{ id: "s-1", kind: "source", updatedAt: 1, value: { title: "Talk", url, sourceType: "site" } }, { id: "m-1", kind: "media", updatedAt: 1, value: { title: "Talk", mediaType: "audio", file: null, sourceId: "s-1" } }] };
  const added = importSiteTexts(library, "m-1", page), texts = added.flatMap(record => record.kind === "text" ? [[record.value.role, record.value.cues.length]] : []);
  expect(texts).toEqual([["description", 0], ["transcript", 3]]);
  expect(importSiteTexts({ ...library, records: [...library.records, ...added] }, "m-1", page)).toEqual([]);
  // A site without its own parser gives only the description.
  expect(importSiteTexts(library, "m-1", { description: " About the talk " })).toMatchObject([{ kind: "text", value: { role: "description", original: "About the talk" } }]);
  expect(validLibraryCommand({ type: "import-site", mediaId: "m-1" })).toBe(true);
  expect(validLibraryCommand({ type: "import-site", mediaId: "m-1", url })).toBe(false);
});

test("audioveda guest pages give metadata, a timed transcript and no media", () => {
  const item = parseSiteItem(audiovedaConfig, fixture("audioveda-item-guest.html"), "https://audioveda.com/audios/1762");
  expect(item).toMatchObject({ provider: "audioveda", url: "https://audioveda.ru/audios/1762", externalId: "1762", title: "Жажда души", author: "Бхакти Судхир Госвами", duration: 4109, published: "2010-08-31", album: "Планета любви", description: "Короткое описание записи.", cover: "https://audioveda.ru/assets/default_cover.png", media: null, loginRequired: true, mediaType: "audio" });
  expect(item.transcript!.language).toBe("ru");
  expect(item.transcript!.cues).toEqual([{ start: 17, end: 79, text: "Первый абзац с выделением." }, { start: 79, end: 201, text: "Второй абзац." }, { start: 201, end: 4109, text: "Третий абзац." }]);
  const signedIn = fixture("audioveda-item-guest.html").replace("href=\"/audios/auth\"", "href=\"/uploads/store/67e883cb63d44114048a29c7a73f974a.mp3\"").replace(/<div class="coolalert">[\s\S]*?<\/div>/, "");
  expect(parseSiteItem(audiovedaConfig, signedIn, "https://audioveda.ru/audios/1762")).toMatchObject({ media: { url: "https://audioveda.ru/uploads/store/67e883cb63d44114048a29c7a73f974a.mp3", auth: "site-session" }, loginRequired: false });
});

test("audioveda collections and authors are feeds; recordings are items", () => {
  expect(feedAddress("https://www.audioveda.ru/unions/123/")).toEqual({ url: union, kind: "playlist", externalId: "123" });
  expect(feedAddress("https://audioveda.com/authors/16")).toEqual({ url: "https://audioveda.ru/authors/16", kind: "channel", externalId: "16" });
  expect(isCollectionLink("https://audioveda.ru/unions/123")).toBe(true); expect(isCollectionLink("https://audioveda.ru/audios/1762")).toBe(false);
  expect(feedItemUrl("https://audioveda.ru/audios/1762?x=1")).toBe("https://audioveda.ru/audios/1762");
  expect(() => feedAddress("https://audioveda.ru/rss")).toThrow();
  expect(feedRequest(union, 0)).toEqual({ type: "http", url: union, auth: "site-session" });
  expect(siteRedirect(union, "/users/sign_in")).toBe("https://audioveda.ru/users/sign_in");
  expect(siteRedirect(union, "https://evil.example/")).toBeNull();
  expect(siteSessionAllowed("https://audioveda.com/audios/1", "site-session")).toBe(true);
  expect(siteSessionAllowed("https://audioveda.ru/audios/1", "none")).toBe(false);
  expect(siteSessionAllowed("https://www.youtube.com/watch?v=aaaaaaaaaaa", "site-session")).toBe(false);
  expect(siteCharset("text/html; charset=windows-1251", "")).toBe("windows-1251"); expect(siteCharset(null, "<meta charset=\"utf-8\">")).toBe("utf-8"); expect(siteCharset("text/html; charset=evil", "")).toBe("utf-8");
});

test("a collection imports as an ordered managed playlist and a subscription finds later entries", () => {
  let library: Library = { schemaVersion: 1, records: [] }, local = newFeedLocalState(), now = 1000;
  const send = (action: FeedAction) => { const result = sourceFeedPolicy(library, local, action, now++); library = result.library; local = result.local; return result; };
  const finish = (html: string) => { const id = local.operation!.id; send({ type: "claim", id }); return send({ type: "complete", id, raw: html }); };
  send({ type: "public", command: feedImportCommand(union, true) });
  finish(fixture("audioveda-union.html"));
  const source = sourceFeeds(library)[0];
  expect(source.value).toMatchObject({ title: "Планета любви", url: union, sourceType: "playlist" });
  const playlist = library.records.find(record => record.kind === "playlist")!;
  const titles = (playlist.value as { mediaIds: string[] }).mediaIds.map(id => library.records.find(record => record.id === id)!.value as { title: string; mediaType: string });
  expect(titles.map(item => item.title)).toEqual(["Жажда души", "Зенит любви", "Вершина служения"]);
  expect(titles.every(item => item.mediaType === "audio")).toBe(true);
  expect(library.records.filter(record => record.kind === "source" && record.value.sourceType === "site").map(record => (record.value as { url: string }).url)).toEqual(["https://audioveda.ru/audios/1762", "https://audioveda.ru/audios/1763", "https://audioveda.ru/audios/1764"]);
  send({ type: "public", command: { type: "configure", sourceId: source.id, subscription: { ...defaultFeedSubscription, autoDownload: "audio" } } });
  send({ type: "public", command: { type: "refresh", sourceId: source.id } });
  const result = finish(fixture("audioveda-union.html").replace("Вершина служения</a></h2>\n      </div>", "Вершина служения</a></h2>\n      </div>\n      <div class=\"item\"><h2><a title=\"Новая\" href=\"/audios/1765\">Новая</a></h2></div>"));
  expect(result.pending).toEqual([{ sourceId: source.id, url: "https://audioveda.ru/audios/1765", audioOnly: true, quality: 720 }]);
});

test("site materials keep description, transcript and cover once per recording", () => {
  let library: Library = { schemaVersion: 1, records: [] }, local = newFeedLocalState();
  const send = (action: FeedAction) => { const result = sourceFeedPolicy(library, local, action, 1000); library = result.library; local = result.local; return result; };
  send({ type: "public", command: feedImportCommand(union) }); const id = local.operation!.id; send({ type: "claim", id }); send({ type: "complete", id, raw: fixture("audioveda-union.html") });
  const media = library.records.find(record => record.kind === "media" && record.value.title === "Жажда души")!;
  expect(siteItemUrl(library, media.id)).toBe("https://audioveda.ru/audios/1762");
  expect(shouldAutoLoadSiteMaterials(library, media.id)).toBe(true);
  const item = parseSiteItem(audiovedaConfig, fixture("audioveda-item-guest.html"), "https://audioveda.ru/audios/1762");
  const records = importSiteMaterials(library, media.id, item, null);
  expect(records.map(record => record.kind)).toEqual(["text", "text", "youtube-materials"]);
  const transcript = records.find(record => record.kind === "text" && record.value.role === "transcript")!;
  expect(transcript.value).toMatchObject({ language: "ru", edited: null });
  expect((transcript.value as { cues: unknown[] }).cues).toHaveLength(3);
  library = { ...library, records: [...library.records, ...records] };
  expect(shouldAutoLoadSiteMaterials(library, media.id)).toBe(false);
  expect(importSiteMaterials(library, media.id, item, null)).toEqual([]);
  expect(() => importSiteMaterials(library, media.id, { ...item, url: "https://audioveda.ru/audios/1" }, null)).toThrow();
});

test("the packaged runtime uses private user configs and skips damaged ones", () => {
  const custom = { format: 1, id: "lectures", name: "Lectures", hosts: ["lectures.example"], auth: "none", item: { path: "^/t/(\\d+)$", title: "og:title" }, collection: { path: "^/s/(\\d+)$", title: "css:h1", items: "a" } };
  const result = androidSourceFeeds({ store: null, deviceId: "d" + "0".repeat(32), siteConfigs: [custom, { broken: true }], now: 1, action: { type: "public", command: { type: "import", url: "https://lectures.example/s/1", subscription: { ...defaultFeedSubscription, enabled: false } } } });
  expect(result.request).toEqual({ type: "http", url: "https://lectures.example/s/1", auth: "none" }); expect(result.arguments).toEqual([]);
  expect(androidSitePolicy({ siteConfigs: [custom], type: "redirect", from: "https://lectures.example/s/1", location: "/s/2" })).toEqual({ url: "https://lectures.example/s/2" });
  androidSitePolicy({ type: "limits" });
  expect(() => feedAddress("https://lectures.example/s/1")).toThrow();
  useSiteConfigs([]);
});
