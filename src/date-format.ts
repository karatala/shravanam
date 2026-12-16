import { writable } from "svelte/store";
import { DEFAULT_DATE_FORMAT, compileDateFormat, isDateFormat, renderDate, type DateFormatPiece } from "@karatala/karatala-ts/date-format";

const key = "shravanam-date-format";
function initialValue() { try { const value = localStorage.getItem(key); return isDateFormat(value) ? value : DEFAULT_DATE_FORMAT; } catch { return DEFAULT_DATE_FORMAT; } }
/** The global date and time pattern with KoMandir variables, for example YYYY-MM-DD HH:ii(:ss). Use it with formatDateTime from @karatala/karatala-ts/date-format. */
export const dateFormat = writable(initialValue());
function patternPieces(format: string) { return compileDateFormat(format) ?? compileDateFormat(DEFAULT_DATE_FORMAT)!; }
/** Only the date part of the pattern, for example "Dec 02" from "YYYY MMM DD HH:ii(:ss)"; the current year stays hidden. */
export function formatDatePart(value: number, format: string, language: string) {
  return renderDate(value, new Date(), patternPieces(format).filter(piece => piece.dateIdx !== undefined && piece.dateIdx < 3), "year", language)?.visible ?? "";
}
/** Only the time part of the pattern without seconds, for example "14:18" or "02:18 PM". */
export function formatTimePart(value: number, format: string, language: string) {
  const pieces: DateFormatPiece[] = [];
  for (const piece of patternPieces(format).filter(piece => piece.dateIdx === undefined)) {
    if (piece.field === "ss") { while (pieces.length && !pieces.at(-1)!.field) pieces.pop(); continue; }
    pieces.push({ ...piece, muted: false });
  }
  return renderDate(value, new Date(), pieces, false, language)?.visible ?? "";
}
export function setDateFormat(value: string): boolean {
  if (!isDateFormat(value)) return false;
  dateFormat.set(value);
  try { if (value === DEFAULT_DATE_FORMAT) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* Keep the current session setting. */ }
  return true;
}
