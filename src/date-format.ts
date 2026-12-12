import { writable } from "svelte/store";
import { DEFAULT_DATE_FORMAT, isDateFormat } from "@karatala/karatala-ts/date-format";

const key = "shravanam-date-format";
function initialValue() { try { const value = localStorage.getItem(key); return isDateFormat(value) ? value : DEFAULT_DATE_FORMAT; } catch { return DEFAULT_DATE_FORMAT; } }
/** The global date and time pattern with KoMandir variables, for example YYYY-MM-DD HH:ii(:ss). Use it with formatDateTime from @karatala/karatala-ts/date-format. */
export const dateFormat = writable(initialValue());
export function setDateFormat(value: string): boolean {
  if (!isDateFormat(value)) return false;
  dateFormat.set(value);
  try { if (value === DEFAULT_DATE_FORMAT) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* Keep the current session setting. */ }
  return true;
}
