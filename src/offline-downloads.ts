import type { FileAction } from "./storage-policy";
export const defaultDownloadPreferences = { autoAudio: true };
/** For a site that gives only a list of parts (HLS) instead of one file. */
export const siteListFormat = "bestaudio[protocol^=m3u8]/best[protocol^=m3u8]";
// Streaming and audio downloads select the same format, so cached stream bytes are reused by the download.
export const mediaCachePolicy = { audioFormat: "bestaudio[protocol=https]/best[protocol=https]", cacheBytes: 4 * 1024 ** 3, keepDays: 14, saveAfterSeconds: 30 } as const;
export type DownloadStatus = { url: string; audioOnly: boolean; quality: number; status: string; error?: string; /** Saved by the application itself. It can disappear, so it is not a download yet. */ cached?: boolean };
export type DownloadAvailability = "unknown" | "none" | "ready" | "pending";
export function downloadAvailabilityFor(items: readonly DownloadStatus[]): DownloadAvailability {
  if (items.some(item => item.status === "ready" && !item.cached)) return "ready";
  return items.some(item => ["queued", "waiting", "downloading", "finishing"].includes(item.status)) ? "pending" : "none";
}
export function downloadFailureText(problem: unknown, russian: boolean): string {
  const code = problem && typeof problem === "object" && "code" in problem ? problem.code : "";
  const text = (english: string, translation: string) => russian ? translation : english;
  switch (code) {
    case "download-background": return text("Android could not start the download. Keep Shravanam open and retry.", "Android не смог запустить загрузку. Оставьте Shravanam открытым и повторите.");
    case "download-storage": return text("Cannot read or save downloads. Check free space and retry.", "Не удалось прочитать или сохранить загрузки. Проверьте свободное место и повторите.");
    case "download-busy": return text("A download is running or stopping. Wait or cancel it.", "Загрузка ещё идёт или останавливается. Дождитесь завершения или отмените её.");
    case "download-missing": return text("The offline file is missing. Download it again.", "Офлайн-файл недоступен. Скачайте его снова.");
    case "download-request": return text("Check the link and selected download format.", "Проверьте ссылку и выбранный формат загрузки.");
    default: return text("Cannot complete the download request. See Settings → Log.", "Не удалось обработать загрузку. Подробности в разделе «Настройки → Журнал».");
  }
}
export type DownloadCommand = { type: "start"; url: string; audioOnly: boolean; quality: number } | { type: "cancel" | "retry"; id: string } | { type: "favorite"; id: string; value: boolean } | { type: "files"; action: FileAction; ids: string[] } | { type: "auto-audio"; value: boolean };
export const validDownloadId = (value: unknown): value is string => typeof value === "string" && /^(?:[A-Za-z0-9_-]{11}|site-[a-f0-9]{24})-(?:audio|video-(?:480|720|1080))$/.test(value);
export function validDownloadCommand(value: unknown): value is DownloadCommand {
  if (!value || typeof value !== "object") return false;
  const command = value as DownloadCommand;
  if (command.type === "auto-audio") return typeof command.value === "boolean";
  if (command.type === "files") return ["trash", "restore", "purge"].includes(command.action) && Array.isArray(command.ids) && command.ids.length > 0 && command.ids.length <= 100 && command.ids.every(validDownloadId) && new Set(command.ids).size === command.ids.length;
  if (command.type === "favorite") return validDownloadId(command.id) && typeof command.value === "boolean";
  if (command.type === "cancel" || command.type === "retry") return validDownloadId(command.id);
  return command.type === "start" && typeof command.url === "string" && command.url.length > 0 && command.url.length <= 2048 && typeof command.audioOnly === "boolean" && [480, 720, 1080].includes(command.quality);
}
export function removableDownloads<Item extends { id: string; sourceId?: string; favorite?: boolean; status: string }>(items: readonly Item[], activeId: string | null, playingId?: string | null, ids?: readonly string[], playingSourceId?: string | null) {
  const selected = ids ? new Set(ids) : null;
  return items.filter(item => (!selected || selected.has(item.id)) && !item.favorite && item.id !== activeId && item.id !== playingId && (!playingSourceId || item.sourceId !== playingSourceId) && !["downloading", "finishing", "cancelling"].includes(item.status));
}
export function groupDownloads<Item extends { sourceId: string; title: string }>(items: readonly Item[]) {
  const groups = new Map<string, { sourceId: string; title: string; items: Item[] }>();
  for (const item of items) {
    const group = groups.get(item.sourceId);
    if (group) group.items.push(item);
    else groups.set(item.sourceId, { sourceId: item.sourceId, title: item.title, items: [item] });
  }
  return [...groups.values()];
}

const runningDownloadStates = new Set(["queued", "waiting", "paused", "downloading", "finishing", "cancelling"]);
export const runningDownload = (status: string) => runningDownloadStates.has(status);
/** Default download order: running and waiting work first, then the rest; both keep the given newest-first order. */
export function runningDownloadsFirst<Item>(items: readonly Item[], running: (item: Item) => boolean) {
  return [...items.filter(running), ...items.filter(item => !running(item))];
}

export function downloadIssue(code: string, russian: boolean) {
  const text = (english: string, translation: string) => russian ? translation : english;
  switch (code) {
    case "missing": return { label: text("File missing", "Файл недоступен"), message: text("The offline file is missing or changed. Download it again.", "Офлайн-файл недоступен или изменился. Скачайте его снова.") };
    case "storage": return { label: text("Storage error", "Ошибка сохранения"), message: text("Cannot save the download. Check free space and retry.", "Не удалось сохранить загрузку. Проверьте свободное место и повторите.") };
    case "permission": return { label: text("Storage access denied", "Нет доступа к хранилищу"), message: text("Android denied access to the download storage.", "Android запретил доступ к хранилищу загрузок.") };
    case "background": return { label: text("Android blocked the start", "Android не разрешил запуск"), message: text("Android did not start the download. Keep the app open and retry.", "Android не запустил загрузку. Оставьте приложение открытым и повторите.") };
    case "extractor": return { label: text("Download engine unavailable", "Модуль загрузки недоступен"), message: text("Cannot start the download engine. Reopen Shravanam and retry.", "Не удалось запустить модуль загрузки. Откройте Shravanam снова и повторите.") };
    case "network": return { label: text("Connection interrupted", "Соединение прервано"), message: text("The connection to YouTube was interrupted. Check the connection and retry.", "Соединение с YouTube прервалось. Проверьте сеть и повторите.") };
    case "source": return { label: text("Source unavailable", "Источник недоступен"), message: text("YouTube did not provide the video for download. Check that the link opens a public video.", "YouTube не предоставил ролик для скачивания. Проверьте, что ссылка ведёт на публичный ролик.") };
    case "file": return { label: text("File check failed", "Файл не прошёл проверку"), message: text("The downloaded file did not pass the offline check. Retry the download.", "Скачанный файл не прошёл проверку. Повторите загрузку.") };
    case "refused": return { label: text("YouTube refused the stream", "YouTube отказал в доступе"), message: text("YouTube found the video but refused to send its audio to this network (HTTP 403). Retry later or switch between Wi-Fi and mobile data.", "YouTube нашёл ролик, но не отдаёт его звук в эту сеть (HTTP 403). Повторите позже или переключитесь между Wi-Fi и мобильным интернетом.") };
    case "format": return { label: text("Format unavailable", "Формат недоступен"), message: text("YouTube did not provide a playable file in this format. Try another format.", "YouTube не предоставил воспроизводимый файл в этом формате. Попробуйте другой формат.") };
    case "interrupted": return { label: text("Download interrupted", "Загрузка прервана"), message: text("Android interrupted the download. See Settings → Log, then retry.", "Android прервал загрузку. Подробности в разделе «Настройки → Журнал».") };
    default: return { label: text("Download failed", "Ошибка загрузки"), message: text("Cannot finish the download. The local log shows the failed step.", "Не удалось завершить загрузку. Шаг сбоя указан в локальном журнале.") };
  }
}
