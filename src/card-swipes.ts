import { get, writable } from "svelte/store";
import type { RecordingCardAction } from "./recording-card";

export const swipeActionIds = ["append", "next", "edit", "share", "trash"] as const;
export type SwipeActionId = typeof swipeActionIds[number];
export type SwipeDirection = "left" | "right";
const swipeActionNames: Record<SwipeActionId, readonly [string, string]> = { append: ["Add to queue", "В конец очереди"], next: ["Play next", "После текущей"], edit: ["Edit", "Изменить"], share: ["Share", "Поделиться"], trash: ["Move to Trash", "В корзину"] };
/** The name of a swipe action in the settings and in their summary. */
export function swipeActionLabel(id: SwipeActionId, russian: boolean) { return swipeActionNames[id][russian ? 1 : 0]; }
type SwipePreferences = Record<SwipeDirection, readonly SwipeActionId[]>;
type CardAction = RecordingCardAction & { tone?: "default" | "primary" | "danger" };
const key = "shravanam-recording-swipes";
const defaults: SwipePreferences = { left: ["trash"], right: ["append", "next"] };

export function isSwipeAction(value: unknown): value is SwipeActionId {
  return swipeActionIds.some(action => action === value);
}
function validOrder(value: unknown): value is SwipeActionId[] {
  return Array.isArray(value) && value.length <= swipeActionIds.length && value.every(isSwipeAction) && new Set(value).size === value.length;
}
export function readCardSwipes(storage: Pick<Storage, "getItem"> | null): SwipePreferences {
  try {
    const saved = JSON.parse(storage?.getItem(key) ?? "null");
    return { left: validOrder(saved?.left) ? saved.left : defaults.left, right: validOrder(saved?.right) ? saved.right : defaults.right };
  } catch { return defaults; }
}
function initialPreferences() {
  try { return readCardSwipes(localStorage); } catch { return defaults; }
}
const preferences = writable(initialPreferences());
export const cardSwipes = { subscribe: preferences.subscribe };

export function setCardSwipe(direction: SwipeDirection, actions: readonly SwipeActionId[]) {
  if (!validOrder(actions)) return;
  const updated = { ...get(preferences), [direction]: [...actions] };
  localStorage.setItem(key, JSON.stringify(updated));
  preferences.set(updated);
}

export function recordingSwipeActions(order: readonly SwipeActionId[], available: Partial<Record<SwipeActionId, CardAction>>) {
  return order.flatMap((id, idx) => {
    const action = available[id];
    return action ? [{ ...action, fullSwipe: idx === 0 }] : [];
  });
}
