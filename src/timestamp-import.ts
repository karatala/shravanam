import { parseTime } from "./timed-text";

/** A timestamp such as 0:00, 12:34, 1:02:03 or 1:02:03.5, alone or in brackets, at the start, inside or at the end of a line. */
export function timestampPattern() { return /(?:^|[\s[(])((?:\d{1,4}:)?\d{1,4}:\d{2}(?:[.,]\d{1,3})?)(?:\]|\))?(?=$|[\s–—|:!?.,;)\]-])/g; }

export function timestampChapters(sources: readonly string[], duration: number, existing: readonly number[]) {
  const chapters = new Map<number, string>();
  for (const source of sources) {
    for (const line of source.slice(0, 1_000_000).split(/\r\n?|\n/)) {
      const matches = [...line.matchAll(timestampPattern())];
      for (const [idx, match] of matches.entries()) {
        let start: number;
        try { start = parseTime(match[1]); } catch { continue; }
        if ((duration > 0 && start >= duration) || start >= 7 * 86400 || chapters.size >= 500) continue;
        const next = matches[idx + 1]?.index ?? line.length;
        let title = line.slice(match.index + match[0].length, next).replace(/^[\s–—|:.,;)\]-]+|[\s|]+$/g, "").slice(0, 4096);
        // A timestamp at the end of a line ("Intro - 0:00") takes the text before it as the title.
        if (!title && matches.length === 1) title = line.slice(0, match.index).replace(/^[\s–—|:•*-]+|[\s–—|:([-]+$/g, "").slice(0, 4096);
        if (!chapters.has(start) || (!chapters.get(start) && title)) chapters.set(start, title);
      }
    }
  }
  const boundaries = [...new Set([...chapters.keys(), ...existing])].sort((first, second) => first - second);
  return boundaries.flatMap((start, idx) => chapters.has(start) && !existing.some(time => Math.abs(time - start) < 0.1)
    ? [{ start, end: boundaries[idx + 1] ?? Math.max(start, duration || start), title: chapters.get(start) ?? "" }] : []);
}
