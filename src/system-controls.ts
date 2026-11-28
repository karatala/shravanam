import { tapeCorrection, type PlaybackCommand } from "./playback";

export type SystemShortcut = { action: string; key: string; modifiers: number; virtualKey: number };
export type SystemCapabilities = { media: boolean; shortcuts: "native" | "portal" | "none"; screenLock: boolean; displayPower: boolean; activity: boolean };
type SystemPlayback = { currentId: string | null; loading: boolean; paused: boolean; time: number; duration: number; backward: number; forward: number; tapeRate?: number; tapeIndependent?: boolean };
const actions = ["toggle", "back", "forward", "open"];
const keyCodes: Record<string, number> = { Space: 0x20, Left: 0x25, Up: 0x26, Right: 0x27, Down: 0x28, Home: 0x24, End: 0x23, PageUp: 0x21, PageDown: 0x22 };
const modifierCodes: Record<string, number> = { Ctrl: 2, Control: 2, Alt: 1, Shift: 4, Super: 8, Win: 8, Meta: 8 };
export function systemShortcut(shortcut: { action: string; key: string }): SystemShortcut | null {
  if (!shortcut || !actions.includes(shortcut.action) || typeof shortcut.key !== "string" || shortcut.key.length > 100) return null;
  const parts = shortcut.key.split("+").map(part => part.trim());
  const key = parts.pop()!;
  let modifiers = 0;
  for (const modifier of parts) { const code = Object.hasOwn(modifierCodes, modifier) ? modifierCodes[modifier] : 0; if (!code || modifiers & code) return null; modifiers |= code; }
  if (!(modifiers & (1 | 2 | 8))) return null;
  const virtualKey = Object.hasOwn(keyCodes, key) ? keyCodes[key] : /^[A-Z0-9]$/.test(key) ? key.charCodeAt(0) : /^F(?:[1-9]|1[0-9]|2[0-4])$/.test(key) ? 111 + Number(key.slice(1)) : 0;
  return virtualKey ? { action: shortcut.action, key: shortcut.key, modifiers, virtualKey } : null;
}
export function systemActionCommand(action: unknown, state: SystemPlayback): PlaybackCommand | null {
  if (!state?.currentId || state.loading) return null;
  const selected = (typeof action === "string" ? { action } : action) as { action?: string; position?: number; offset?: number; value?: number } | null;
  if (!selected || typeof selected !== "object") return null;
  if (selected.action === "play") return { type: "pause", value: false };
  if (selected.action === "pause" || selected.action === "stop") return { type: "pause", value: true };
  if (selected.action === "toggle") return { type: "toggle" };
  const time = Number.isFinite(state.time) ? Math.max(0, state.time) : 0;
  const duration = Number.isFinite(state.duration) && state.duration > 0 ? state.duration : Number.MAX_SAFE_INTEGER;
  if (["back", "previous", "rewind"].includes(selected.action!)) return { type: "seek", time: Math.max(0, time - state.backward) };
  if (["forward", "next", "fastforward"].includes(selected.action!)) return { type: "seek", time: Math.min(duration, time + state.forward) };
  if (selected.action === "seek" && typeof selected.position === "number" && Number.isFinite(selected.position) && selected.position >= 0) return { type: "seek", time: Math.min(duration, selected.position) };
  if (selected.action === "seek-relative" && typeof selected.offset === "number" && Number.isFinite(selected.offset)) return { type: "seek", time: Math.max(0, Math.min(duration, time + selected.offset)) };
  if (selected.action === "speed" && typeof selected.value === "number" && Number.isFinite(selected.value)) {
    const factor = (state.tapeRate ?? tapeCorrection.neutral) / tapeCorrection.neutral;
    if (factor !== 1 && state.tapeIndependent === false) return null;
    const speed = selected.value / factor;
    if (speed >= 0.25 && speed <= 3) return { type: "speed", value: speed };
  }
  return null;
}
export function systemScreenLocked(message: { sessionLocked?: unknown; displayOff?: unknown } | null | undefined) {
  if (typeof message?.sessionLocked !== "boolean" || typeof message?.displayOff !== "boolean") return undefined;
  return message.sessionLocked && message.displayOff;
}
export function systemCapabilities(value: unknown): SystemCapabilities | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as SystemCapabilities;
  return [input.media, input.screenLock, input.displayPower, input.activity].every(flag => typeof flag === "boolean") && ["native", "portal", "none"].includes(input.shortcuts) ? { media: input.media, shortcuts: input.shortcuts, screenLock: input.screenLock, displayPower: input.displayPower, activity: input.activity } : null;
}
export const systemVolumeValue = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
