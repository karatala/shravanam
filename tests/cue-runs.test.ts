import { describe, expect, test } from "bun:test";
import { cueRows, currentCueRow, joinedCueRows, nonSpeechMark } from "../src/cue-runs";
import { readSubtitleView, saveSubtitleView } from "../src/subtitle-view";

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

describe("joined subtitle lines", () => {
  const lines = (...texts: string[]) => texts.map((text, idx) => cue(idx * 2, idx * 2 + 2, text));
  const shown = (cues: ReturnType<typeof cue>[]) => joinedCueRows(cues).map(row => [row.first, row.last, row.text]);

  test("short lines become one fragment with the time of all of them", () => {
    const rows = joinedCueRows(lines("Good evening,", "today we\ntalk about", "attention."));
    expect(rows).toEqual([{ first: 0, last: 2, start: 0, end: 6, text: "Good evening, today we talk about attention.", count: 1 }]);
    expect(currentCueRow(rows, 3)).toBe(0);
  });

  test("a pause, another speaker and a mark without speech start a new row", () => {
    expect(shown([cue(0, 2, "One"), cue(3, 4, "two"), cue(9, 10, "three")])).toEqual([[0, 1, "One two"], [2, 2, "three"]]);
    expect(shown(lines("Will you come?", "- Yes.", ">> Good."))).toEqual([[0, 0, "Will you come?"], [1, 1, "- Yes."], [2, 2, ">> Good."]]);
    expect(shown(lines("Words", "[Music]", "[Music]", "more"))).toEqual([[0, 0, "Words"], [1, 2, "[Music]"], [3, 3, "more"]]);
  });

  test("a fragment ends with a complete sentence or before it gets too long, and no line is lost", () => {
    const sentence = "This is one complete sentence with more than sixty symbols in it.";
    expect(shown(lines(sentence, "Next."))).toEqual([[0, 0, sentence], [1, 1, "Next."]]);
    const many = lines(...Array.from({ length: 50 }, (_, idx) => `word ${idx} without an end`)), rows = joinedCueRows(many);
    expect(rows.every(row => row.text.length <= 160)).toBe(true);
    expect(rows.map(row => row.text).join(" ")).toBe(many.map(line => line.text).join(" "));
  });

  test("overlapping lines of automatic subtitles join too", () => expect(shown([cue(0, 4, "so today"), cue(2, 6, "we start")])).toEqual([[0, 1, "so today we start"]]));

  test("joined lines and auto-scroll are on until the person changes them", () => {
    let saved: string | null = null;
    const storage = { getItem: () => saved, setItem: (_: string, value: string) => { saved = value; } };
    expect(readSubtitleView(storage)).toEqual({ grouped: true, follow: true });
    saveSubtitleView({ grouped: false, follow: true }, storage);
    expect(readSubtitleView(storage)).toEqual({ grouped: false, follow: true });
    saved = "broken"; expect(readSubtitleView(storage)).toEqual({ grouped: true, follow: true });
  });
});
