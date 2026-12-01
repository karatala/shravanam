import type { SleepMarker, SleepTimelineMarker } from "./sleep";

export function sleepResumePosition(marker: SleepMarker | null | undefined, events: SleepTimelineMarker[], mediaId: string | null, position: number, firstMinutes: number, now: number): number | null {
  if (!marker || marker.mediaId !== mediaId || marker.pausedAt === null || marker.resumePending === false || !Number.isFinite(marker.time) || marker.time < 0 || !Number.isFinite(marker.pausedAt) || marker.pausedAt < 0 || !Number.isFinite(position) || Math.abs(position - marker.pausedAt) > 0.25 || !Number.isFinite(now) || !Number.isFinite(firstMinutes) || firstMinutes < 1 || firstMinutes > 240) return null;
  const stop = events.filter(event => event.kind === "sleep" && Number.isSafeInteger(event.createdAt) && event.createdAt >= 0 && Math.abs(event.time - marker.pausedAt!) < 0.1 && (event.from === undefined || Math.abs(event.from - marker.time) < 0.1)).sort((first, second) => second.createdAt - first.createdAt)[0];
  if (!stop) return null;
  return Math.max(0, now - stop.createdAt) <= firstMinutes * 60_000 ? marker.pausedAt : marker.time;
}
