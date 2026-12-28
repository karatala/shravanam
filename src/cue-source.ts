import { parseTime } from "./timed-text";

/**
 * Line by line editing of a SRT or WebVTT source (owner note of 2026-12-28). Every change replaces only its own part of the source text, so the header,
 * STYLE, REGION and NOTE blocks, cue ids, cue settings and the tags inside a text stay as they were. Line ends and a byte order mark are kept.
 */
export type SourceCue = { index: number; start: number; end: number; text: string; textFrom: number; textTo: number; timingFrom: number; timingTo: number; blockFrom: number; blockTo: number; settings: string; id: string | null };
export type CueSource = { text: string; eol: string; bom: string; webvtt: boolean; cues: SourceCue[] };

const timing = /^(\S+)\s+-->\s+(\S+)([ \t]+.*)?$/;

export function readCueSource(source: string): CueSource {
  const bom = source.startsWith("\uFEFF") ? "\uFEFF" : "";
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const text = source.slice(bom.length).replace(/\r\n?/g, "\n");
  const webvtt = /^\s*WEBVTT(?:[ \t].*)?(?:\n|$)/.test(text);
  const cues: SourceCue[] = [];
  const separator = /\n[ \t]*\n/g;
  let blockFrom = 0, blockIdx = 0;
  while (blockFrom <= text.length) {
    separator.lastIndex = blockFrom;
    const found = separator.exec(text);
    const blockTo = found ? found.index : text.length;
    const block = text.slice(blockFrom, blockTo);
    const skip = !block.trim() || webvtt && (blockIdx === 0 && /^\s*WEBVTT/.test(block) || /^(?:NOTE(?:[ \t]|$)|STYLE$|REGION$)/.test(block.trimStart().split("\n")[0]));
    if (!skip) {
      const lead = block.length - block.trimStart().length;
      const lines = block.slice(lead).split("\n");
      const timingIdx = lines[0].includes("-->") ? 0 : 1;
      const match = lines[timingIdx]?.match(timing);
      if (match) {
        try {
          const start = parseTime(match[1]), end = parseTime(match[2]);
          const timingFrom = blockFrom + lead + (timingIdx ? lines[0].length + 1 : 0);
          const timingTo = timingFrom + lines[timingIdx].length;
          // Line ends after the last cue of the file are not its text. A space at the end of a line is: the person may be typing the next word.
          const cueTo = blockFrom + block.replace(/(?:\n[ \t]*)+$/, "").length;
          const textFrom = Math.min(timingTo + 1, cueTo);
          cues.push({ index: cues.length, start, end, text: text.slice(textFrom, cueTo), textFrom, textTo: cueTo, timingFrom, timingTo, blockFrom: blockFrom + lead, blockTo: cueTo, settings: match[3] ?? "", id: timingIdx ? lines[0] : null });
        } catch { /* A wrong time stays in the source; the Source view shows it and saving reports it. */ }
      }
    }
    if (!found) break;
    blockFrom = found.index + found[0].length;
    blockIdx++;
  }
  return { text, eol, bom, webvtt, cues };
}

function written(parsed: CueSource, text: string) {
  return parsed.bom + (parsed.eol === "\n" ? text : text.replace(/\n/g, parsed.eol));
}

function replaced(text: string, from: number, to: number, value: string) { return text.slice(0, from) + value + text.slice(to); }

/** A clock in the style of the file: 00:01:02.345 for WebVTT, 00:01:02,345 for SRT. */
export function cueClock(seconds: number, webvtt: boolean) {
  const millis = Math.max(0, Math.round(seconds * 1000)), pad = (value: number, size = 2) => String(value).padStart(size, "0");
  return `${pad(Math.floor(millis / 3600000))}:${pad(Math.floor(millis / 60000) % 60)}:${pad(Math.floor(millis / 1000) % 60)}${webvtt ? "." : ","}${pad(millis % 1000, 3)}`;
}

/** An empty line ends a cue, so a new text keeps its line breaks but has no empty line; an empty text keeps one no-break space (a line of a plain space would end the cue), so the cue stays a cue. */
function cueText(value: string) { return value.replace(/\r\n?/g, "\n").replace(/\n[ \t]*(?=\n)/g, "").replace(/^\n+|\n+$/g, "") || "\u00A0"; }

/** SRT numbers the cues; after an insert or a removal the numbers follow the order again. WebVTT ids are names and stay. */
function renumbered(parsed: CueSource, text: string) {
  if (parsed.webvtt) return text;
  const cues = readCueSource(text).cues;
  for (let idx = cues.length - 1; idx >= 0; idx--) {
    const cue = cues[idx];
    if (cue.id !== null && /^\d+$/.test(cue.id.trim()) && cue.id.trim() !== String(idx + 1)) text = replaced(text, cue.blockFrom, cue.blockFrom + cue.id.length, String(idx + 1));
  }
  return text;
}

export function setCueText(parsed: CueSource, index: number, value: string) {
  const cue = parsed.cues[index];
  if (!cue) return written(parsed, parsed.text);
  const before = cue.textFrom > cue.timingTo ? "" : "\n";
  return written(parsed, replaced(parsed.text, cue.textFrom, cue.textTo, before + cueText(value)));
}

export function setCueTimes(parsed: CueSource, index: number, start: number, end: number) {
  const cue = parsed.cues[index];
  if (!cue) return written(parsed, parsed.text);
  return written(parsed, replaced(parsed.text, cue.timingFrom, cue.timingTo, `${cueClock(start, parsed.webvtt)} --> ${cueClock(Math.max(start, end), parsed.webvtt)}${cue.settings}`));
}

export function removeCue(parsed: CueSource, index: number) {
  const cue = parsed.cues[index];
  if (!cue) return written(parsed, parsed.text);
  const next = parsed.text.slice(cue.blockTo).match(/^\n[ \t]*\n/);
  const from = next ? cue.blockFrom : Math.max(0, parsed.text.lastIndexOf("\n\n", cue.blockFrom - 1));
  const to = next ? cue.blockTo + next[0].length : cue.blockTo;
  return written(parsed, renumbered(parsed, replaced(parsed.text, from, to, "")));
}

export function insertCueAfter(parsed: CueSource, index: number, start: number, end: number, value: string) {
  const cue = parsed.cues[index];
  const at = cue ? cue.blockTo : parsed.text.replace(/\s+$/, "").length;
  const block = `${parsed.webvtt ? "" : `${(cue?.index ?? -1) + 2}\n`}${cueClock(start, parsed.webvtt)} --> ${cueClock(Math.max(start, end), parsed.webvtt)}\n${cueText(value)}`;
  return written(parsed, renumbered(parsed, replaced(parsed.text, at, at, "\n\n" + block)));
}

/** Two cues from one: the text splits at the given place (or between the middle words), the time in the same proportion. */
export function splitCue(parsed: CueSource, index: number, at?: number) {
  const cue = parsed.cues[index];
  if (!cue) return written(parsed, parsed.text);
  const source = cue.text;
  let place = at ?? -1;
  if (place <= 0 || place >= source.length) { const middle = Math.floor(source.length / 2), space = source.lastIndexOf(" ", middle); place = space > 0 ? space : middle; }
  const first = source.slice(0, place).trim(), second = source.slice(place).trim();
  const middle = cue.start + (cue.end - cue.start) * (place / Math.max(1, source.length));
  const shorter = readCueSource(setCueTimes(parsed, index, cue.start, middle));
  const withText = readCueSource(setCueText(shorter, index, first));
  return insertCueAfter(withText, index, middle, cue.end, second);
}

/** One cue from this one and the next: their texts on two lines, from the start of this one to the end of the next. */
export function mergeCueWithNext(parsed: CueSource, index: number) {
  const cue = parsed.cues[index], next = parsed.cues[index + 1];
  if (!cue || !next) return written(parsed, parsed.text);
  const longer = readCueSource(setCueTimes(parsed, index, cue.start, Math.max(cue.end, next.end)));
  const joined = readCueSource(setCueText(longer, index, `${cue.text.trim()}\n${next.text.trim()}`));
  return removeCue(joined, index + 1);
}

/** The cue that holds the time, or -1. */
export function cueAt(cues: readonly { start: number; end: number }[], time: number) {
  return cues.findIndex(cue => time >= cue.start && time < cue.end);
}
