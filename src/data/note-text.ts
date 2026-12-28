import { feedDigest } from "../source-feeds";

/** The one note of a recording or a list and the description of a list (2026-12-28, db/memo.ts). Their record IDs depend only on their owner, so each device gives the same ID. */
export const noteRecordId = (targetId: string) => `n-${feedDigest(targetId)}`;
export const descriptionRecordId = (targetId: string) => `pd-${feedDigest(targetId)}`;

/** A time in a note: 1:02:03 or 02:03, the form that the description and the subtitles show. A press on it in the note goes to this place. */
export function noteClock(seconds: number) {
  const total = Math.max(0, Math.floor(seconds)), hours = Math.floor(total / 3600), minutes = Math.floor(total / 60) % 60;
  return `${hours ? `${hours}:` : ""}${String(minutes).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
/** One paragraph of a note: the time on its own line, then the quote as a Markdown quote, then the text. Subtitle lines added to the note use the same form. */
export function noteParagraph(time: number | null, quote: string | null, text: string) {
  return [time === null ? "" : noteClock(time), ...(quote?.trim() ? quote.trim().split(/\r?\n/).map(line => `> ${line}`) : []), text.trim()].filter(Boolean).join("\n");
}
/** The note with a new paragraph at its end. */
export function appendParagraph(text: string, paragraph: string) { return paragraph ? text.trimEnd() ? `${text.trimEnd()}\n\n${paragraph}` : paragraph : text; }

