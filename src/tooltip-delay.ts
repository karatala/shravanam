import { writable } from "svelte/store";
import { DEFAULT_TOOLTIP_DELAY, isTooltipDelay } from "@karatala/ui/tooltip-delay.ts";

const key = "shravanam-tooltip-delay";
function initialValue() { try { const value = Number(localStorage.getItem(key)); return isTooltipDelay(value) ? value : DEFAULT_TOOLTIP_DELAY; } catch { return DEFAULT_TOOLTIP_DELAY; } }
/** Milliseconds before a tooltip opens, the shared standard from @karatala/ui/tooltip-delay.ts. */
export const tooltipDelay = writable(initialValue());
export function setTooltipDelay(value: number): boolean {
  if (!isTooltipDelay(value)) return false;
  tooltipDelay.set(value);
  try { if (value === DEFAULT_TOOLTIP_DELAY) localStorage.removeItem(key); else localStorage.setItem(key, String(value)); } catch { /* Keep the current session setting. */ }
  return true;
}
