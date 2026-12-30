import { browserDownloadUrl } from "./download-choice";

/** One entry of the private stream cache. active: bytes are written to the cache now. ranges: only for the open and the next recording, the saved parts of its file as shares from 0 to 1. */
export type CachedStream = { url: string; bytes: number; total: number; active: boolean; ranges?: readonly SavedShare[] };
export type SavedShare = readonly [start: number, end: number];
/** One download of one format. status accepts the desktop, Android and transfer queue names. */
export type TransferItem = { url: string; status: string; percent?: number; /** A ready file that the application saved by itself. */ cached?: boolean };
/** paused: a download that the person or the queue paused; queued: it waits for its turn. */
export type TransferState = "downloading" | "queued" | "paused" | "saved" | "failed" | "stopped" | "caching" | "cached" | "online";
export type RecordingTransfer = { state: TransferState; percent?: number };

const downloadStates: Record<string, TransferState> = {
  downloading: "downloading", running: "downloading", finishing: "downloading", queued: "queued", waiting: "queued", paused: "paused", ready: "saved", failed: "failed", interrupted: "stopped",
};
// Running work is shown first, then the best stored copy. A full download is more useful than a cached stream.
const priority: TransferState[] = ["downloading", "queued", "paused", "saved", "caching", "cached", "failed", "stopped", "online"];
const wholePercent = (value: number) => Math.max(0, Math.min(100, Math.floor(value)));

export function downloadTransfer(item: Pick<TransferItem, "status" | "percent" | "cached">): RecordingTransfer | undefined {
  const state = item.cached && item.status === "ready" ? "cached" : downloadStates[item.status];
  return state && { state, ...((state === "downloading" || state === "paused" || state === "stopped") && item.percent !== undefined && Number.isFinite(item.percent) ? { percent: wholePercent(item.percent) } : {}) };
}

/** The state to show for each canonical web address. An address without an entry is available online only. */
export function recordingTransfers(items: readonly TransferItem[], streams: readonly CachedStream[] = []) {
  const transfers = new Map<string, RecordingTransfer>();
  const add = (url: string, next: RecordingTransfer | undefined) => {
    if (!next) return;
    const key = browserDownloadUrl(url) ?? url, current = transfers.get(key);
    const order = current ? priority.indexOf(next.state) - priority.indexOf(current.state) : -1;
    if (order < 0 || order === 0 && (next.percent ?? 0) > (current?.percent ?? 0)) transfers.set(key, next);
  };
  for (const item of items) add(item.url, downloadTransfer(item));
  for (const stream of streams) if (stream.total > 0 && (stream.bytes > 0 || stream.active)) add(stream.url, { state: stream.active ? "caching" : "cached", percent: wholePercent(stream.bytes / stream.total * 100) });
  return transfers;
}

/** The saved parts of the open recording for the timeline. Several formats can be saved; the most complete one counts. A place in the file is close to the same place in the time, not equal to it. */
export function savedShares(streams: readonly CachedStream[] = [], sourceUrl?: string | null): readonly SavedShare[] {
  const key = sourceUrl && (browserDownloadUrl(sourceUrl) ?? sourceUrl);
  if (!key) return [];
  return streams.filter(stream => stream.ranges && stream.total > 0 && (browserDownloadUrl(stream.url) ?? stream.url) === key).sort((first, second) => second.bytes / second.total - first.bytes / first.total)[0]?.ranges ?? [];
}

export function transferLabel({ state, percent }: RecordingTransfer, russian: boolean) {
  const text = (english: string, translation: string) => russian ? translation : english;
  const label = {
    downloading: text("Downloading to this device", "Скачивается в загрузки"), queued: text("Waiting in the download queue", "Ждёт в очереди загрузок"), paused: text("Download paused", "Загрузка на паузе"), saved: text("Downloaded", "Скачано"),
    failed: text("Download failed", "Не скачалось"), stopped: text("Download stopped", "Загрузка остановлена"), caching: text("Saving to the cache", "Сохраняется в кеш"), cached: text("In the cache", "В кеше"), online: text("Online only, not downloading", "Только онлайн, не скачивается"),
  }[state];
  if (state === "cached") return percent === undefined || percent >= 100 ? text("The whole file is in the cache", "Целиком в кеше") : text(`Part in the cache · ${percent}%`, `Частично в кеше · ${percent}%`);
  return percent === undefined ? label : `${label} · ${percent}%`;
}
