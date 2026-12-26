/** Repeat, shuffle and A-B rules shared by the desktop host, the browser player and the packaged Android runtime. */
export type RepeatMode = "off" | "queue" | "one";
export const repeatModes: readonly RepeatMode[] = ["off", "queue", "one"];
/** Without end only point A is set; playback continues until point B completes the loop. */
export type AbLoop = { start: number; end?: number };

const shortestAbLoop = 0.5;
/** Point B stays before the end of the recording, so the loop never meets the end-of-file rules. */
const endGuard = 0.25;

export const validRepeatMode = (value: unknown): value is RepeatMode => repeatModes.includes(value as RepeatMode);

/** Without a queue "queue" and "one" repeat the same recording, so a player that has no queue uses only one of them. */
export function nextRepeatMode(mode: RepeatMode, hasQueue: boolean): RepeatMode {
  const modes = hasQueue ? repeatModes : repeatModes.filter(value => value !== "queue");
  return modes[(modes.indexOf(mode) + 1) % modes.length];
}

/** The A-B button: the first press sets A, the second sets B, the third clears both. */
export function nextAbLoop(loop: AbLoop | null, time: number, duration: number): AbLoop | null {
  const point = Math.max(0, duration > 0 ? Math.min(time, duration - endGuard) : time);
  if (!loop) return { start: point };
  if (loop.end !== undefined) return null;
  if (Math.abs(point - loop.start) < shortestAbLoop) return loop;
  return { start: Math.min(loop.start, point), end: Math.max(loop.start, point) };
}

/** The loop of a saved A-B segment, with the same limits as the button. Null when the points do not give a loop in this recording. */
export function exactAbLoop(start: number, end: number, duration: number): AbLoop | null {
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  const limit = (time: number) => Math.max(0, duration > 0 ? Math.min(time, duration - endGuard) : time), first = limit(Math.min(start, end)), last = limit(Math.max(start, end));
  return last - first < shortestAbLoop ? null : { start: first, end: last };
}

/** True when playback itself reached point B. A seek past B continues without a jump, as in mpv. */
export function reachedAbEnd(loop: AbLoop | null | undefined, previous: number, time: number) {
  return loop?.end !== undefined && previous < loop.end && time >= loop.end;
}

/** Shuffled play order of queue indexes. The current entry goes first and the saved queue order does not change. */
export function shuffledOrder(length: number, idx: number, random: () => number = Math.random): number[] {
  const rest = Array.from({ length }, (_, index) => index).filter(index => index !== idx);
  for (let last = rest.length - 1; last > 0; last--) {
    const chosen = Math.floor(random() * (last + 1));
    [rest[last], rest[chosen]] = [rest[chosen], rest[last]];
  }
  return idx >= 0 ? [idx, ...rest] : rest;
}

export function validQueueOrder(value: unknown, length: number): value is number[] {
  return Array.isArray(value) && value.length === length && new Set(value).size === length && value.every(index => Number.isInteger(index) && index >= 0 && index < length);
}

/** Queue indexes to try in turn after the current entry. The host plays the first one that is available. */
export function queueSequence(length: number, idx: number, order: readonly number[] | undefined, repeat: RepeatMode, direction: 1 | -1 = 1): number[] {
  const sequence = order ? [...order] : Array.from({ length }, (_, index) => index);
  const place = sequence.indexOf(idx);
  const before = sequence.slice(0, Math.max(0, place)), after = sequence.slice(place + 1), current = place < 0 ? [] : [idx];
  const [near, far] = direction === 1 ? [after, before] : [before.reverse(), after.reverse()];
  return repeat === "queue" ? [...near, ...far, ...current] : near;
}

/** Entries added right after the current one play next; other new entries get random places among the entries that wait. */
export function insertIntoOrder(order: readonly number[], idx: number, insertion: number, count: number, random: () => number = Math.random): number[] {
  const next = order.map(index => index >= insertion ? index + count : index);
  const place = next.indexOf(idx) + 1;
  for (let offset = 0; offset < count; offset++) {
    const target = insertion === idx + 1 ? place + offset : place + Math.floor(random() * (next.length - place + 1));
    next.splice(target, 0, insertion + offset);
  }
  return next;
}

/** Keeps the play order when one queue entry moves or, without a destination, leaves the queue. */
export function moveInOrder(order: readonly number[], from: number, to?: number): number[] {
  return order.flatMap(index => {
    if (index === from) return to === undefined ? [] : [to];
    const removed = index > from ? index - 1 : index;
    return [to !== undefined && removed >= to ? removed + 1 : removed];
  });
}

/** An entry chosen by the person plays now; the entries that still wait keep their places after it. */
export function pickFromOrder(order: readonly number[], idx: number, chosen: number): number[] {
  if (chosen === idx) return [...order];
  const rest = order.filter(index => index !== chosen);
  rest.splice(rest.indexOf(idx) + 1, 0, chosen);
  return rest;
}

/** The next recording of the queue gets its stream address this many seconds before it starts. */
export const preloadLeadSeconds = 180;
export const defaultPreloadNext = true;
/** remaining: seconds of listening until the end of the current recording; a negative or missing value means that the duration is not known. */
export const shouldPreloadNext = (remaining: unknown) => typeof remaining === "number" && remaining >= 0 && remaining <= preloadLeadSeconds;
