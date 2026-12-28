import { describe, expect, test } from "bun:test";
import { cueRows, currentCueRow, nonSpeechMark } from "../src/cue-runs";

const cue = (start: number, end: number, text: string) => ({ start, end, text });

describe("folded subtitle rows", () => {
  test("marks without speech are bracketed tags or music signs only", () => {
    for (const text of ["[MUSIC]", "[Музыка]", "(музыка)", " ♪ ", "♪♪", "[Applause]"]) expect(nonSpeechMark(text)).toBe(true);
    for (const text of ["Hello", "[MUSIC] and words", "Да, да", "♪ la la ♪"]) expect(nonSpeechMark(text)).toBe(false);
  });

  test("a run of the same mark is one row with its range and count", () => {
    const cues = [cue(0, 5, "Hello"), cue(60, 61, "[MUSIC]"), cue(70, 70, "[MUSIC]"), cue(70, 70, "[music]"), cue(72, 74, "[MUSIC]"), cue(74, 76, "[MUSIC]"), cue(80, 82, "Bye")];
    const rows = cueRows(cues);
    expect(rows.map(row => [row.first, row.last, row.start, row.end, row.text, row.count])).toEqual([
      [0, 0, 0, 5, "Hello", 1],
      [1, 5, 60, 76, "[MUSIC]", 5],
      [6, 6, 80, 82, "Bye", 1],
    ]);
    // The cues themselves do not change.
    expect(cues).toHaveLength(7);
  });

  test("repeated speech and different marks stay separate rows", () => {
    expect(cueRows([cue(0, 1, "Yes"), cue(1, 2, "Yes"), cue(2, 3, "Yes")])).toHaveLength(3);
    expect(cueRows([cue(0, 1, "[MUSIC]"), cue(1, 2, "[Applause]"), cue(2, 3, "[MUSIC]")])).toHaveLength(3);
    expect(cueRows([cue(0, 1, "[MUSIC]"), cue(1, 2, "Words"), cue(2, 3, "[MUSIC]")])).toHaveLength(3);
  });

  test("the current row covers the whole folded range, also between its lines", () => {
    const rows = cueRows([cue(0, 5, "Hello"), cue(60, 61, "[MUSIC]"), cue(70, 70, "[MUSIC]"), cue(74, 76, "[MUSIC]")]);
    expect(currentCueRow(rows, 2)).toBe(0);
    expect(currentCueRow(rows, 65)).toBe(1);
    expect(currentCueRow(rows, 75.5)).toBe(1);
    expect(currentCueRow(rows, 30)).toBe(-1);
  });
});
