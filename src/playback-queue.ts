export type PlaybackQueue = { id: string; mediaIds: string[]; idx: number };
type QueuePosition = { index: number; mediaId: string };
export type PlaybackQueueEdit = QueuePosition & { queueId: string; destination?: QueuePosition };

export const playbackQueueLimit = 20000;
export const manualPlaybackQueueId = "playback-queue";

export function enqueuePlayback(queue: PlaybackQueue | null | undefined, mediaIds: readonly string[], afterCurrent: boolean) {
  const prior = queue?.mediaIds ?? [];
  if (prior.length + mediaIds.length > playbackQueueLimit) throw new Error("The playback queue is full. / Очередь воспроизведения заполнена.");
  const idx = queue?.idx ?? -1;
  const insertion = afterCurrent ? idx + 1 : prior.length;
  const next = { id: queue?.id ?? manualPlaybackQueueId, idx, mediaIds: [...prior.slice(0, insertion), ...mediaIds, ...prior.slice(insertion)] };
  return { insertion, queue: next };
}

export function queuedRecording(queue: PlaybackQueue | null | undefined, index: number, mediaId: string) {
  if (queue?.mediaIds[index] !== mediaId) throw new Error("The playback queue changed. Choose the recording again. / Очередь изменилась. Выберите запись снова.");
  return mediaId;
}

export function editPlaybackQueue(queue: PlaybackQueue | null | undefined, edit: PlaybackQueueEdit): PlaybackQueue | null {
  const { queueId, index, mediaId, destination } = edit;
  if (!queue || queue.id !== queueId || index <= queue.idx || queue.mediaIds[index] !== mediaId ||
      destination && (destination.index <= queue.idx || queue.mediaIds[destination.index] !== destination.mediaId)) {
    throw new Error("The playback queue changed. Check its current order and try again. / Очередь изменилась. Проверьте текущий порядок и повторите действие.");
  }
  const mediaIds = [...queue.mediaIds];
  mediaIds.splice(index, 1);
  if (destination) mediaIds.splice(destination.index, 0, mediaId);
  return mediaIds.length ? { ...queue, mediaIds } : null;
}

export const noPlayableQueueEntries = "None of these recordings can play on this device. / На этом устройстве нет доступных записей для добавления в очередь.";
