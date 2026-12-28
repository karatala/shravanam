import { writable } from "svelte/store";

/**
 * Short status messages (owner note of 2026-12-28): the Player has no reserved status row; a status shows in a banner above the bottom of the page.
 * A message of a finished action (for example "Loaded · 2 chapters") closes by itself after a few seconds or by its Close button.
 */
export type StatusMessage = { id: number; text: string };
export const statusMessage = writable<StatusMessage | null>(null);
export const statusMessageMs = 6000;
let sequence = 0, timer: ReturnType<typeof setTimeout> | undefined;

export function showStatus(text: string, timeout = statusMessageMs) {
  const id = ++sequence;
  statusMessage.set({ id, text });
  clearTimeout(timer);
  timer = setTimeout(() => closeStatus(id), timeout);
}

/** Closes the message; with an id only that message, so a newer one stays. */
export function closeStatus(id?: number) {
  statusMessage.update(current => !current || id === undefined || current.id === id ? null : current);
}
