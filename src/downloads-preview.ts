import type { AndroidDownload, AndroidDownloadsState } from "./android-player";
import type { BackgroundWorkState } from "./background-client";
import { createTransferQueue, reduceTransferQueue, type TransferQueueCommand } from "./transfer-queue";

export const previewDownloadUrl = "https://www.youtube.com/watch?v=jNQXAC9IVRw";
const queuedUrl = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const megabyte = 1_000_000;

export function previewTransfer(state: BackgroundWorkState, command: TransferQueueCommand): BackgroundWorkState {
  const queue = reduceTransferQueue(state.queue, command, { now: Date.now(), connected: true, wifi: true, metered: false, storedBytes: 4 * megabyte, freeBytes: 8_000 * megabyte });
  return { ...state, queue, running: queue.jobs.some(job => job.status === "running") };
}

export function previewDownloads(): { downloads: AndroidDownloadsState; background: BackgroundWorkState } {
  const total = 24 * megabyte, downloaded = 9 * megabyte;
  const ready: AndroidDownload = { id: "jNQXAC9IVRw-audio", sourceId: "jNQXAC9IVRw", url: previewDownloadUrl, title: "Sample audio", audioOnly: true, quality: 720,
    status: "ready", bytes: 4 * megabyte, downloaded: 4 * megabyte, total: 4 * megabyte, audioBitrateKbps: 128, speed: 0, eta: 0, percent: 100, part: 0, error: "" };
  const working: AndroidDownload = { id: "dQw4w9WgXcQ-video-720", sourceId: "dQw4w9WgXcQ", url: queuedUrl, title: "Sample video", audioOnly: false, quality: 720,
    status: "downloading", downloaded, total, speed: megabyte, eta: 15, percent: Math.floor(downloaded / total * 100), part: 1, error: "" };

  let background: BackgroundWorkState = { supported: true, enabled: true, autoMedia: false, intervalMinutes: 60, lastRun: null, lastSuccess: null, lastError: null, running: false, queue: createTransferQueue() };
  background = previewTransfer(background, { type: "enqueue", request: { type: "download", url: queuedUrl, audioOnly: false, quality: 720 }, origin: "manual", total });
  const queued = background.queue.jobs[0];
  background = previewTransfer(background, { type: "start", id: queued.id });
  background = previewTransfer(background, { type: "progress", id: queued.id, generation: background.queue.jobs[0].generation, bytes: downloaded, total });
  return { downloads: { items: [ready, working], activeId: working.id, autoAudio: true, managementSupported: true }, background };
}
