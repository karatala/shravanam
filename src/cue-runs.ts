/**
 * Reading rows of a subtitle track (owner decision of 2026-12-28): a run of the same mark without speech, such as [MUSIC], [Музыка], (музыка)
 * or ♪, shows as one row "01:00–01:14 [MUSIC] ×5". Only the view changes: the cues, the export and the source editor keep every line.
 * Repeated phrases of speech are never folded.
 */
export type CueRow = { first: number; last: number; start: number; end: number; text: string; count: number };

/** A whole line that is one bracketed mark or only music signs. */
export function nonSpeechMark(text: string) {
  return /^\s*(?:\[[^\]\n]{1,40}\]|\([^)\n]{1,40}\)|[♪♫\s]*[♪♫][♪♫\s]*)\s*$/u.test(text);
}

const markKey = (text: string) => text.trim().replace(/\s+/g, " ").toLocaleLowerCase();

export function cueRows(cues: readonly { start: number; end: number; text: string }[]): CueRow[] {
  const rows: CueRow[] = [];
  cues.forEach((cue, idx) => {
    const previous = rows.at(-1);
    if (previous && previous.last === idx - 1 && nonSpeechMark(cue.text) && nonSpeechMark(previous.text) && markKey(cue.text) === markKey(previous.text)) {
      previous.last = idx; previous.count++; previous.end = Math.max(previous.end, cue.end);
      return;
    }
    rows.push({ first: idx, last: idx, start: cue.start, end: cue.end, text: cue.text, count: 1 });
  });
  return rows;
}

/** A fragment ends after a pause of this many seconds, at this many symbols, or after a complete sentence when it has a usable length. */
const fragmentPause = 1.5, fragmentLength = 160, sentenceLength = 60;

/** Rows with short neighbouring speech lines joined into fragments, for reading. A new speaker ("- Yes", ">> Yes"), a pause and a mark without speech start a new row. */
export function joinedCueRows(cues: readonly { start: number; end: number; text: string }[]): CueRow[] {
  const rows: CueRow[] = [];
  for (const row of cueRows(cues)) {
    const text = row.text.replace(/\s+/g, " ").trim(), previous = rows.at(-1);
    const joins = previous && text && row.count === 1 && previous.count === 1 && !nonSpeechMark(text) && !nonSpeechMark(previous.text) && !/^(?:[-–—]|>>)/.test(text)
      && row.start - previous.end <= fragmentPause && previous.text.length + 1 + text.length <= fragmentLength && !(previous.text.length >= sentenceLength && /[.!?…]["'»”)]*$/.test(previous.text));
    if (joins) { previous.last = row.last; previous.end = Math.max(previous.end, row.end); previous.text = (previous.text + " " + text).trim(); }
    else rows.push({ ...row, text });
  }
  return rows;
}

/** The row that holds the playback time, or -1. Inside a folded run the whole row is current, also in a gap between its lines. */
export function currentCueRow(rows: readonly CueRow[], time: number) {
  return rows.findIndex(row => time >= row.start && time < row.end);
}
