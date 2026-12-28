import { writable } from "svelte/store";

/** The buttons that the person can put on view in the Player and the mini player (Settings, View, "Player buttons"). All others are in the More popup of the Player. The Editor button was removed with the Editor page and the Note button with notes at a time (owner notes of 2026-12-28); a stored "editor" or "note" is skipped as an unknown name. */
export const playerButtonIds = ["bookmark", "ab", "speed", "repeat", "shuffle", "queue", "sleep", "open"] as const;
export type PlayerButtonId = typeof playerButtonIds[number];
/** "title": the row under the title; "side": beside Play, split evenly left and right; "mini": the mini player. */
export type PlayerButtonPlace = "title" | "side" | "mini";
export type PlayerButtons = Record<PlayerButtonPlace, PlayerButtonId[]>;
export const playerButtonLimits: Record<PlayerButtonPlace, number> = { title: 6, side: 4, mini: 4 };
export const defaultPlayerButtons: PlayerButtons = { title: ["shuffle", "queue"], side: ["bookmark", "ab", "speed", "repeat"], mini: ["bookmark", "ab", "speed", "queue"] };
const key = "shravanam-player-buttons";

function isButton(value: unknown): value is PlayerButtonId { return typeof value === "string" && (playerButtonIds as readonly string[]).includes(value); }
function copyDefaults(): PlayerButtons { return { title: [...defaultPlayerButtons.title], side: [...defaultPlayerButtons.side], mini: [...defaultPlayerButtons.mini] }; }

/** Reads a stored set. Unknown names are skipped, a list keeps its limit, and a button is never twice in the Player (title and side). A value that is not a set gives the default set. */
export function parsePlayerButtons(raw: unknown): PlayerButtons {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return copyDefaults();
  const value = raw as Record<string, unknown>;
  if (!(["title", "side", "mini"] as const).every(place => Array.isArray(value[place]))) return copyDefaults();
  const list = (place: PlayerButtonPlace, taken: Set<PlayerButtonId>) => {
    const result: PlayerButtonId[] = [];
    for (const item of value[place] as unknown[]) if (isButton(item) && !taken.has(item) && result.length < playerButtonLimits[place]) { result.push(item); taken.add(item); }
    return result;
  };
  const player = new Set<PlayerButtonId>();
  return { title: list("title", player), side: list("side", player), mini: list("mini", new Set()) };
}

function initialValue(): PlayerButtons { try { const stored = localStorage.getItem(key); return stored ? parsePlayerButtons(JSON.parse(stored)) : copyDefaults(); } catch { return copyDefaults(); } }
export const playerButtons = writable<PlayerButtons>(initialValue());
export function setPlayerButtons(value: PlayerButtons) {
  const next = parsePlayerButtons(value);
  playerButtons.set(next);
  try { if (JSON.stringify(next) === JSON.stringify(defaultPlayerButtons)) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(next)); } catch { /* Keep the current session setting. */ }
}

/** The side and mini buttons split evenly: the first half at the left, the rest at the right. */
export function splitButtons(list: readonly PlayerButtonId[]) { const half = Math.floor(list.length / 2); return { left: list.slice(0, half), right: list.slice(half) }; }

/** The side buttons that fit when each side has room for perSide buttons. The edge buttons (the first at the left, the last at the right) go to the More popup first. */
export function fittingSide(list: readonly PlayerButtonId[], perSide: number) {
  const { left, right } = splitButtons(list), room = Math.max(0, perSide);
  return { left: left.slice(Math.max(0, left.length - room)), right: right.slice(0, room), hidden: [...left.slice(0, Math.max(0, left.length - room)), ...right.slice(room)] };
}

const names: Record<PlayerButtonId, [string, string]> = { bookmark: ["Bookmark", "Закладка"], ab: ["A-B repeat", "Отрезок A-B"], speed: ["Speed", "Скорость"], repeat: ["Repeat", "Повтор"], shuffle: ["Shuffle", "Случайный порядок"], queue: ["Queue", "Очередь"], sleep: ["Sleep timer", "Таймер сна"], open: ["Open recording", "Открыть запись"] };
export function playerButtonName(id: PlayerButtonId, russian: boolean) { return names[id][russian ? 1 : 0]; }
/** The icon of a button in lists and in the More popup; speed shows its value instead. */
export const playerButtonIcons = { bookmark: "bookmarkAdd", ab: "abLoop", speed: "clock", repeat: "repeat", shuffle: "shuffle", queue: "playlist", sleep: "moon", open: "folderOpen" } as const satisfies Record<PlayerButtonId, string>;

/** Moves a button one step in its list; it stays in place at an end. */
export function moveButton(list: readonly PlayerButtonId[], id: PlayerButtonId, step: number) {
  const result = [...list], from = result.indexOf(id), to = from + step;
  if (from < 0 || to < 0 || to >= result.length) return result;
  result.splice(from, 1); result.splice(to, 0, id);
  return result;
}
