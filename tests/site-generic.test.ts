import { expect, test } from "bun:test";
import { directMediaUrl, discoverFeed, genericPageMedia } from "../src/sites/generic";
import { siteRedirect, siteSessionAllowed } from "../src/sites/fetch-policy";
import { feedAddress, feedItemUrl, feedRequest, isCollectionLink, newFeedLocalState, parseFeedPage, sourceFeeds } from "../src/source-feeds";
import { sourceFeedPolicy, type FeedAction } from "../src/source-feed-engine";
import { defaultFeedSubscription } from "../src/source-feed-types";
import type { Library } from "../src/data/model";

const feedUrl = "https://podcast.example/feed.xml";
const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel>
<title><![CDATA[Talks & <More>]]></title><link>https://podcast.example/</link>
<item><title>Third</title><link>https://podcast.example/3</link><enclosure url="https://cdn.example/3.mp3?t=1" type="audio/mpeg" length="1"/></item>
<item><title>Second</title><media:content url="https://cdn.example/track/2" type="audio/mpeg"/></item>
<item><title>No media</title><link>https://podcast.example/x</link></item>
<item><title>First</title><enclosure url="https://cdn.example/1.m4a" type="audio/mp4"/></item>
</channel></rss>`;
const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><title>Atom talks</title><entry><title>One</title><link rel="alternate" href="https://a.example/1"/><link rel="enclosure" type="audio/ogg" href="https://a.example/1.ogg"/></entry></feed>`;

test("generic feeds read RSS enclosures, media:content and Atom enclosures", () => {
  expect(isCollectionLink(feedUrl)).toBe(true); expect(isCollectionLink("https://podcast.example/about")).toBe(false);
  expect(feedAddress(feedUrl)).toEqual({ url: feedUrl, kind: "playlist", externalId: feedUrl });
  expect(feedRequest(feedUrl, 0)).toEqual({ type: "http", url: feedUrl, auth: "none" });
  const page = parseFeedPage(rss, feedUrl, 0);
  expect(page.title).toBe("Talks & <More>");
  expect(page.items).toEqual([{ url: "https://cdn.example/3.mp3?t=1", title: "Third", index: 1 }, { url: "https://cdn.example/track/2", title: "Second", index: 2 }, { url: "https://cdn.example/1.m4a", title: "First", index: 3 }]);
  expect(parseFeedPage(atom, "https://a.example/podcast.atom", 0).items).toEqual([{ url: "https://a.example/1.ogg", title: "One", index: 1 }]);
  expect(siteRedirect(feedUrl, "https://feeds.other.example/x.xml")).toBe("https://feeds.other.example/x.xml");
  expect(siteSessionAllowed(feedUrl, "site-session")).toBe(false);
});

test("typed feed items without extensions import as audio recordings", () => {
  let library: Library = { schemaVersion: 1, records: [] }, local = newFeedLocalState();
  const send = (action: FeedAction) => { const result = sourceFeedPolicy(library, local, action, 1000); library = result.library; local = result.local; return result; };
  send({ type: "public", command: { type: "import", url: feedUrl, subscription: { ...defaultFeedSubscription, enabled: false } } });
  const id = local.operation!.id; send({ type: "claim", id }); send({ type: "complete", id, raw: rss.replace("https://cdn.example/track/2", "https://cdn.example/track/2.mp3") });
  expect(sourceFeeds(library)[0].value.title).toBe("Talks & <More>");
  expect(library.records.filter(record => record.kind === "media").map(record => record.value)).toEqual([
    { title: "Third", mediaType: "audio", file: null, sourceId: expect.any(String) }, { title: "Second", mediaType: "audio", file: null, sourceId: expect.any(String) }, { title: "First", mediaType: "audio", file: null, sourceId: expect.any(String) }]);
});

test("ordinary pages expose media through JSON-LD, og:audio, elements and links", () => {
  expect(directMediaUrl("https://cdn.example/a.MP3#t=3")).toBe("https://cdn.example/a.MP3"); expect(directMediaUrl("http://cdn.example/a.mp3")).toBe("https://cdn.example/a.mp3"); expect(directMediaUrl("ftp://cdn.example/a.mp3")).toBeNull();
  expect(feedItemUrl("https://cdn.example/a.mp3")).toBe("https://cdn.example/a.mp3");
  const base = "https://site.example/talk/1";
  expect(genericPageMedia(`<script type="application/ld+json">{"@type":"PodcastEpisode","name":"Ep","duration":"PT2M","associatedMedia":{"contentUrl":"/m/ep.mp3"}}</script>`, base)).toEqual({ url: "https://site.example/m/ep.mp3", title: "Ep", mediaType: "audio", duration: 120 });
  expect(genericPageMedia(`<meta property="og:title" content="T"><meta property="og:audio" content="https://cdn.example/x.ogg">`, base)).toMatchObject({ url: "https://cdn.example/x.ogg", title: "T" });
  expect(genericPageMedia(`<h1>V</h1><video><source src="clip.mp4"></video>`, base)).toMatchObject({ url: "https://site.example/talk/clip.mp4", mediaType: "video" });
  expect(genericPageMedia(`<a href="/files/lecture.mp3?dl=1">Download</a>`, base)?.url).toBe("https://site.example/files/lecture.mp3?dl=1");
  expect(genericPageMedia(`<a href="ftp://other.example/x.mp3">x</a><p>nothing</p>`, base)).toBeNull();
  expect(discoverFeed(`<link rel="alternate" type="application/rss+xml" href="/rss.xml">`, base)).toBe("https://site.example/rss.xml");
});
