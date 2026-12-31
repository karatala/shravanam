import { validSourceIdRules, type SourceIdRule } from "./source-file-id";
import { feedAddress, feedTitleLanguage } from "./source-feeds";
import { httpsUpgrade } from "./sites/https";
import { siteMediaErrorText } from "./sites/resolve";

export type BrowserMediaVisit = { url: string; title: string; thumbnail?: string; playedAt: number; kind: "audio" | "video" };

export function playlistAddress(value: string) {
  try { const feed = feedAddress(value); return feed.kind === "playlist" ? feed.url : undefined; } catch { return undefined; }
}

export type SourceScript = { id: string; name: string; matches: string[]; enabled: boolean };
export type DownloadItem = { id: string; url: string; name: string; audioOnly: boolean; quality: number; status: "queued" | "downloading" | "paused" | "ready" | "interrupted" | "failed"; percent: number; error?: string; insecure?: boolean; /** The file is in Trash since this time, in milliseconds. */ trashedAt?: number } & import("./download-facts").DownloadFacts;
export type DownloadPreview = { url: string; audioOnly: boolean; quality: number; bytes?: number; approximate?: boolean; format?: string; height?: number; audioBitrateKbps?: number };
/** A private user site config. source is the saved JSON text. */
export type SourceSiteConfig = { id: string; name: string; hosts: string[]; source: string };
export type SourceState = { browser: { open: boolean; url: string; title: string; insecure?: boolean; reader?: boolean }; scripts: SourceScript[]; siteConfigs?: SourceSiteConfig[]; downloads: DownloadItem[]; browserHistory?: BrowserMediaVisit[]; idRules?: SourceIdRule[]; script?: { id: string; name: string; source: string }; downloadPreview?: DownloadPreview };
export type DownloadsQueueCommand = { type: "downloads-queue"; action: "pause" | "resume" | "cancel" | "move"; ids: string[]; beforeId?: string | null };
/** Moves downloaded files to Trash and back, or deletes the ones in Trash. */
export type DownloadFilesCommand = { type: "download-files"; action: "trash" | "restore" | "purge"; ids: string[] };
export type SourceCommand = DownloadsQueueCommand | DownloadFilesCommand | { type: "import-playlist"; url: string; titleLanguage?: string } | { type: "queue-playlist"; id: string; audioOnly: boolean; quality: number } | { type: "source-id-rules"; rules: SourceIdRule[] } | { type: "open-files" | "open-browser" | "close-browser" | "back" | "forward" | "reload" } | { type: "toolbar-overlay"; value: boolean } | { type: "reader-mode"; enabled: boolean } | { type: "navigate"; address: string } | { type: "play"; audioOnly: boolean } | { type: "preview-download"; url: string; audioOnly: boolean; quality: number } | { type: "download"; url: string; audioOnly: boolean; quality: number; /** The Browser toolbar sends it: closing Browser then plays this recording. */ fromBrowser?: true } | { type: "open-download" | "cancel-download" | "retry-download" | "read-script"; id: string } | { type: "import-script"; name: string; source: string; id?: string } | { type: "toggle-script"; id: string; enabled: boolean } | { type: "import-site-config"; source: string } | { type: "remove-site-config"; id: string };
export type SourceBridge = { getState: () => Promise<SourceState>; command: (command: SourceCommand) => Promise<SourceState> };

const downloadId = (value: unknown) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
export function validSourceCommand(command: SourceCommand): boolean {
  if (!command || typeof command !== "object" || Array.isArray(command)) return false;
  if (command.type === "open-files") return Object.keys(command).length === 1;
  if (command.type === "toolbar-overlay") return Object.keys(command).length === 2 && typeof command.value === "boolean";
  if (command.type === "reader-mode") return Object.keys(command).length === 2 && typeof command.enabled === "boolean";
  if (["open-browser", "close-browser", "back", "forward", "reload"].includes(command.type)) return true;
  if (command.type === "navigate") return typeof command.address === "string" && command.address.length > 0 && command.address.length <= 2048;
  if (command.type === "source-id-rules") return validSourceIdRules(command.rules);
  if (command.type === "import-playlist") return typeof command.url === "string" && !!playlistAddress(command.url) && (command.titleLanguage === undefined || feedTitleLanguage(command.titleLanguage) === command.titleLanguage);
  if (command.type === "downloads-queue") return ["pause", "resume", "cancel", "move"].includes(command.action) && Array.isArray(command.ids) && command.ids.length > 0 && command.ids.length <= 5000 && command.ids.every(downloadId) && (command.beforeId === undefined || command.action === "move" && (command.beforeId === null || downloadId(command.beforeId)));
  if (command.type === "download-files") return ["trash", "restore", "purge"].includes(command.action) && Array.isArray(command.ids) && command.ids.length > 0 && command.ids.length <= 5000 && command.ids.every(downloadId);
  if (command.type === "queue-playlist") return typeof command.id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(command.id) && typeof command.audioOnly === "boolean" && [480, 720, 1080].includes(command.quality);
  if (command.type === "play") return typeof command.audioOnly === "boolean";
  if (command.type === "import-script") return typeof command.name === "string" && command.name.length <= 256 && command.name.endsWith(".js") && typeof command.source === "string" && command.source.length <= 128 * 1024 && (command.id === undefined || typeof command.id === "string" && /^[a-f0-9]{64}$/.test(command.id));
  if (command.type === "import-site-config") return Object.keys(command).length === 2 && typeof command.source === "string" && command.source.length <= 64 * 1024;
  if (command.type === "remove-site-config") return Object.keys(command).length === 2 && typeof command.id === "string" && /^[a-z][a-z0-9-]{1,39}$/.test(command.id);
  if (command.type === "download" || command.type === "preview-download") return typeof command.url === "string" && command.url.length <= 2048 && typeof command.audioOnly === "boolean" && [480, 720, 1080].includes(command.quality);
  if (["open-download", "cancel-download", "retry-download", "toggle-script", "read-script"].includes(command.type)) {
    if (!("id" in command) || !downloadId(command.id)) return false;
    return command.type !== "toggle-script" || typeof command.enabled === "boolean";
  }
  return false;
}

export class SourceError extends Error {}

export function sourceFailure(error: unknown): string {
  if (error instanceof Error && error.message.includes(" / ")) return error.message;
  if (error && typeof error === "object" && "code" in error && error.code === "youtube-link") return "Cannot use this link. Select one YouTube video, for example https://www.youtube.com/watch?v=dQw4w9WgXcQ. / Не удалось использовать ссылку. Выберите отдельный ролик YouTube, например https://www.youtube.com/watch?v=dQw4w9WgXcQ.";
  if (error && typeof error === "object" && "code" in error && error.code === "missing-downloader") return "Cannot open YouTube: yt-dlp is missing. Install yt-dlp or update IINA, then retry. / Не удалось открыть YouTube: yt-dlp не найден. Установите yt-dlp или обновите IINA и повторите попытку.";
  if (error && typeof error === "object" && "code" in error && error.code === "youtube-live") return "This live stream is not supported yet. Select a recorded video. / Прямой эфир пока не поддерживается. Выберите записанный ролик.";
  if (error && typeof error === "object" && "code" in error && error.code === "ENOSPC") return "Not downloaded: this disk has no free space. Delete files that you do not need or clear the cache in Settings, Storage, then retry; finished bytes are kept. / Не скачано: на диске нет места. Удалите ненужные файлы или очистите кэш в разделе «Настройки → Хранилище» и повторите; скачанная часть сохранена.";
  const { code, mediaName, name } = (error && typeof error === "object" ? error : {}) as { code?: unknown; mediaName?: string; name?: string };
  if (typeof code === "string" && code.startsWith("site-")) return siteMediaErrorText(code.slice(5), `https://${mediaName ?? name ?? ""}`);
  return "Cannot use sources. Check the connection, free space and profile access, then restart Shravanam and retry. / Не удалось открыть источники. Проверьте подключение, свободное место и доступ к профилю, затем перезапустите Shravanam и повторите попытку.";
}

/**
 * Decision for a top-level website navigation or redirect: null blocks it. For a plain http:// address, upgraded is true and
 * the adapter loads the HTTPS address instead, as browsers do. Sites such as audioveda.ru redirect to http:// after sign-in.
 */
export function sourceNavigation(input: string): { url: string; upgraded: boolean } | null {
  try {
    const target = new URL(httpsUpgrade(input));
    if (target.protocol !== "https:" || target.username || target.password) return null;
    return { url: target.href, upgraded: /^http:/i.test(input) };
  } catch { return null; }
}

/**
 * A link with target="blank" or window.open asks for a new window. The source browser has one view, so the address opens there
 * with the same rules as a navigation; null means ignore it. audioveda.ru opens tags, recordings and mp3 links this way.
 */
export function sourceNewWindow(input: string | undefined): string | null {
  return input ? sourceNavigation(input)?.url ?? null : null;
}

/** Upgrades in a row to the same host within this window mean that the HTTPS site sends the browser back to HTTP. */
export const sourceUpgradeLimit = { count: 3, windowMs: 10000 };

export function sourceAddress(input: string): string {
  const value = input.trim();
  if (!value || value.length > 2048) throw new SourceError('Enter a search or an HTTPS address, for example https://www.youtube.com/. / Введите запрос или HTTPS-адрес, например https://www.youtube.com/.');
  if (!/^[a-z][a-z\d+.-]*:/i.test(value)) return `https://www.youtube.com/results?search_query=${encodeURIComponent(value)}`;
  try {
    const url = new URL(httpsUpgrade(value));
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch { /* Show one actionable address error below. */ }
  throw new SourceError(`Cannot open «${value}». Use an HTTPS address, for example https://www.youtube.com/. / Не удалось открыть «${value}». Используйте HTTPS-адрес, например https://www.youtube.com/.`);
}
