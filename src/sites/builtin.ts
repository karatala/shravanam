import { checkSiteConfig, type SiteConfig } from "./config";

/**
 * audioveda.ru: lists and metadata are public. Playback and download need a signed-in site session.
 * The media rules accept only an audio element or a download link that ends in .mp3, so the guest link /audios/auth is never used.
 * Checked on a signed-in page: a#download_link points to /uploads/store/<hash>.mp3 on the same host and answers ranges with audio/mpeg.
 */
export const audiovedaConfig: SiteConfig = checkSiteConfig({
  format: 1,
  id: "audioveda",
  name: "AudioVeda",
  hosts: ["audioveda.ru", "audioveda.com"],
  auth: "site-session",
  item: {
    path: "^/audios/(\\d+)$",
    title: ["jsonld:name", "og:title", "css:.main-content h1"],
    author: ["jsonld:author.name", "meta:author"],
    duration: ["jsonld:duration", "css:.playtime"],
    published: ["jsonld:datePublished"],
    cover: ["og:image"],
    description: ["jsonld:description", "css:.main-content .annotation"],
    album: ["jsonld:isPartOf.name"],
    media: ["css:audio[src]@src", "css:audio source[src]@src", "css:a#download_link[href$='.mp3']@href"],
    mediaType: "audio",
    loginRequired: ["css:.coolalert a[href='/users/sign_in']", "css:a#download_link[href='/audios/auth']@href"],
    transcript: { cue: "#transcribt p", time: "span.timing", language: "ru" },
  },
  collection: { path: "^/unions/(\\d+)$", title: ["css:.union_info h1", "og:title"], items: ".items-list a[href^='/audios/']" },
  author: { path: "^/authors/(\\d+)$", title: ["css:.info h1", "og:title"], items: ".author_unions a[href^='/audios/'], .main-content a[href^='/audios/']" },
});

export const builtinSiteConfigs = (): SiteConfig[] => [audiovedaConfig];
