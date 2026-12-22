import { insertIntoOrder, moveInOrder, pickFromOrder, shuffledOrder, validQueueOrder } from "./playback-modes";

/** order is the shuffled play order of indexes into mediaIds; without it the queue plays in its saved order. */
export type PlaybackQueue = { id: string; mediaIds: string[]; idx: number; order?: number[] };
type QueuePosition = { index: number; mediaId: string };
export type PlaybackQueueEdit = QueuePosition & { queueId: string; destination?: QueuePosition };

export const playbackQueueLimit = 20000;
export const manualPlaybackQueueId = "playback-queue";

const queueId = (value: unknown): value is string => typeof value === "string" && /^[a-z][a-z0-9_-]{0,95}$/.test(value);

/** Validates a queue saved by a playback host before it is restored at startup. */
export function savedPlaybackQueue(value: unknown): PlaybackQueue | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { id, mediaIds, idx, order } = value as Record<string, unknown>;
  if (!queueId(id) || !Array.isArray(mediaIds) || !mediaIds.length || mediaIds.length > playbackQueueLimit || !mediaIds.every(queueId)) return null;
  if (typeof idx !== "number" || !Number.isInteger(idx) || idx < -1 || idx >= mediaIds.length) return null;
  return { id, mediaIds: [...mediaIds], idx, ...(validQueueOrder(order, mediaIds.length) ? { order: [...order] } : {}) };
}

/** Adds a shuffled play order when shuffle is on, or returns the queue to its saved order when it is off. */
export function withQueueOrder(queue: PlaybackQueue | null, shuffle: boolean): PlaybackQueue | null {
  if (!queue || shuffle === !!queue.order) return queue;
  const { id, mediaIds, idx } = queue;
  return { id, mediaIds, idx, ...(shuffle ? { order: shuffledOrder(mediaIds.length, idx) } : {}) };
}

/** The queue after the person starts one of its entries. */
export function pickQueued(queue: PlaybackQueue, index: number): PlaybackQueue {
  return { ...queue, idx: index, ...(queue.order ? { order: pickFromOrder(queue.order, queue.idx, index) } : {}) };
}

/** The queue without recordings that were deleted from the library. */
export function removeQueued(queue: PlaybackQueue, removed: ReadonlySet<string>): PlaybackQueue | null {
  const kept = queue.mediaIds.map((mediaId, index) => ({ mediaId, index })).filter(entry => !removed.has(entry.mediaId));
  if (!kept.length) return null;
  const places = new Map(kept.map((entry, place) => [entry.index, place]));
  return { ...queue, mediaIds: kept.map(entry => entry.mediaId), idx: kept.filter(entry => entry.index <= queue.idx).length - 1, ...(queue.order ? { order: queue.order.flatMap(index => places.get(index) ?? []) } : {}) };
}

export function enqueuePlayback(queue: PlaybackQueue | null | undefined, mediaIds: readonly string[], afterCurrent: boolean) {
  const prior = queue?.mediaIds ?? [];
  if (prior.length + mediaIds.length > playbackQueueLimit) throw new Error("The playback queue is full. / Очередь воспроизведения заполнена.");
  const idx = queue?.idx ?? -1;
  const insertion = afterCurrent ? idx + 1 : prior.length;
  const next = { id: queue?.id ?? manualPlaybackQueueId, idx, mediaIds: [...prior.slice(0, insertion), ...mediaIds, ...prior.slice(insertion)], ...(queue?.order ? { order: insertIntoOrder(queue.order, idx, insertion, mediaIds.length) } : {}) };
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
  return mediaIds.length ? { ...queue, mediaIds, ...(queue.order ? { order: moveInOrder(queue.order, index, destination?.index) } : {}) } : null;
}

export const noPlayableQueueEntries = "None of these recordings can play on this device. / На этом устройстве нет доступных записей для добавления в очередь.";
