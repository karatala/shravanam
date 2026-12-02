import { parseTime } from "./timed-text";

export function timestampChapters(sources: readonly string[], duration: number, existing: readonly number[]) {
  const chapters = new Map<number, string>();
  for (const source of sources) {
    for (const line of source.slice(0, 1_000_000).split(/\r\n?|\n/)) {
      const matches = [...line.matchAll(/(?:^|[\s[(])((?:\d{1,4}:)?\d{1,4}:\d{2}(?:[.,]\d{1,3})?)(?:\]|\))?(?=$|[\s–—|:!?-])/g)];
      for (const [idx, match] of matches.entries()) {
        let start: number;
        try { start = parseTime(match[1]); } catch { continue; }
        if ((duration > 0 && start >= duration) || start >= 7 * 86400 || chapters.size >= 500) continue;
        const next = matches[idx + 1]?.index ?? line.length;
        const title = line.slice(match.index + match[0].length, next).replace(/^[\s–—|:-]+|[\s|]+$/g, "").slice(0, 4096);
        if (!chapters.has(start) || (!chapters.get(start) && title)) chapters.set(start, title);
      }
    }
  }
  const boundaries = [...new Set([...chapters.keys(), ...existing])].sort((first, second) => first - second);
  return boundaries.flatMap((start, idx) => chapters.has(start) && !existing.some(time => Math.abs(time - start) < 0.1)
    ? [{ start, end: boundaries[idx + 1] ?? Math.max(start, duration || start), title: chapters.get(start) ?? "" }] : []);
}
