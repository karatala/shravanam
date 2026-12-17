import { DataError } from "../data/model";
import { parseSiteItem, type SiteItem } from "./config";
import { directMediaType, directMediaUrl, genericPageMedia } from "./generic";
import { siteConfigById } from "./index";
import { providerForItem, type SiteAuth } from "./provider";

/** A playable recording on a site other than YouTube. url is the canonical page or media address that identifies it. */
export type SiteSource = { provider: string; url: string; auth: SiteAuth; mediaType: "audio" | "video"; direct: boolean };
/** What one page read found. media.url is a short-lived address: platforms keep it in memory only. */
export type SiteMedia = { media: { url: string; auth: SiteAuth }; title: string; mediaType: "audio" | "video"; item: SiteItem | null; description?: string; cover?: string; duration?: number };

/** A site recording link, or null for YouTube and unsupported addresses. Configured sites win over the generic fallback. */
export function siteSource(input: string): SiteSource | null {
  const found = providerForItem(input);
  if (!found || found.provider.id === "youtube") return null;
  const direct = found.provider.id === "generic" ? directMediaUrl(found.url) : null;
  return { provider: found.provider.id, url: found.url, auth: found.provider.auth, mediaType: direct ? directMediaType(direct) : found.provider.itemMediaType, direct: !!direct };
}

export class SiteMediaError extends Error {
  constructor(public code: "auth" | "missing") { super(code); }
}

/** True when a response is the media itself, for example a feed enclosure behind a tracking address. */
export const mediaContentType = (value: string | null) => /^(?:audio|video)\/|^application\/(?:ogg|x-mpegurl|vnd\.apple\.mpegurl)\b/i.test((value ?? "").trim());

const typeExtensions: Record<string, string> = { "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/aac": "aac", "audio/ogg": "ogg", "audio/opus": "opus", "audio/flac": "flac", "audio/wav": "wav", "audio/x-wav": "wav", "audio/webm": "webm", "video/mp4": "mp4", "video/webm": "webm", "video/x-matroska": "mkv", "video/quicktime": "mov" };
/** File extension for a downloaded site recording: from the address, then from Content-Type, else null. */
export function siteMediaExtension(url: string, contentType: string | null): string | null {
  const fromPath = /\.(mp3|m4a|m4b|aac|ogg|oga|opus|flac|wav|webm|mp4|m4v|mkv|mov)$/i.exec(directMediaUrl(url)?.split("?")[0] ?? "")?.[1];
  return fromPath?.toLowerCase() ?? typeExtensions[(contentType ?? "").split(";")[0].trim().toLowerCase()] ?? null;
}

/**
 * Media of one site page. Throws SiteMediaError "auth" when the site shows its guest text and no media,
 * so the person can sign in in Browser, and SiteMediaError "missing" when the page has no media.
 */
export function siteMediaFromPage(source: SiteSource, html: string): SiteMedia {
  if (source.provider !== "generic") {
    const config = siteConfigById(source.provider);
    if (!config) throw new DataError("reference");
    const item = parseSiteItem(config, html, source.url);
    if (!item.media) throw new SiteMediaError(item.loginRequired ? "auth" : "missing");
    const result: SiteMedia = { media: item.media, title: item.title, mediaType: item.mediaType, item };
    if (item.description) result.description = item.description;
    if (item.cover) result.cover = item.cover;
    if (item.duration !== undefined) result.duration = item.duration;
    return result;
  }
  const page = genericPageMedia(html, source.url);
  if (!page) throw new SiteMediaError("missing");
  const result: SiteMedia = { media: { url: page.url, auth: "none" }, title: page.title, mediaType: page.mediaType, item: null };
  if (page.description) result.description = page.description;
  if (page.cover) result.cover = page.cover;
  if (page.duration !== undefined) result.duration = page.duration;
  return result;
}

/** User-facing text for a failed site recording, in English and Russian separated by " / ". */
export function siteMediaErrorText(code: string, url: string): string {
  const host = (/^https:\/\/([^/?#]+)/i.exec(url)?.[1] ?? "").replace(/^www\./, "");
  if (code === "auth") return `Cannot play this recording: ${host} plays it only for signed-in users. Open ${host} in Browser, sign in there, then retry. / Не удалось воспроизвести запись: ${host} даёт её только после входа. Откройте ${host} в Browser, войдите на сайт и повторите.`;
  if (code === "missing") return `Cannot find audio or video on this page. Open the page of one recording, for example https://audioveda.ru/audios/1762, or a direct .mp3 link. / На странице нет аудио или видео. Откройте страницу одной записи, например https://audioveda.ru/audios/1762, или прямую ссылку на .mp3.`;
  if (code === "network") return `Cannot read ${host}. Check the connection and retry. / Не удалось прочитать ${host}. Проверьте подключение и повторите.`;
  if (code === "local") return `Did not open this recording: its link leads to ${host}, an address inside your home network. A public page or feed must not use such addresses. If this is your own device, paste its link yourself, for example https://192.168.1.20/talk.mp3. / Запись не открыта: её ссылка ведёт на ${host} - адрес внутри домашней сети. Чужая страница или лента не должна использовать такие адреса. Если это ваше устройство, вставьте ссылку сами, например https://192.168.1.20/talk.mp3.`;
  return `Cannot read this site page. If the site changed, update its parser in Settings → Site scripts → Site parsers, then retry. / Не удалось разобрать страницу сайта. Если сайт изменился, обновите его парсер в Settings → Site scripts → Site parsers и повторите.`;
}
