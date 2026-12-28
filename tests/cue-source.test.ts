import { describe, expect, test } from "bun:test";
import { cueAt, insertCueAfter, mergeCueWithNext, readCueSource, removeCue, setCueText, setCueTimes, splitCue } from "../src/cue-source";
import { parseSubtitles } from "../src/timed-text";

const vtt = "WEBVTT Kind: captions\n\nSTYLE\n::cue { color: lime }\n\nNOTE keep me\n\nintro\n00:00:01.000 --> 00:00:03.000 align:start line:0\nHello <b>world</b>\n\n00:00:04.000 --> 00:00:06.500\nSecond line\ncontinues\n";
const srt = "1\r\n00:00:01,000 --> 00:00:02,000\r\nOne\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nTwo\r\n\r\n3\r\n00:00:05,000 --> 00:00:06,000\r\nThree\r\n";

describe("line by line subtitle editing", () => {
  test("reads the cues with their places and skips the header, STYLE and NOTE blocks", () => {
    const parsed = readCueSource(vtt);
    expect(parsed.webvtt).toBe(true);
    expect(parsed.cues.map(cue => [cue.start, cue.end, cue.text, cue.id, cue.settings])).toEqual([[1, 3, "Hello <b>world</b>", "intro", " align:start line:0"], [4, 6.5, "Second line\ncontinues", null, ""]]);
  });

  test("a new text changes only that cue: styles, notes, ids, settings and tags of others stay", () => {
    const result = setCueText(readCueSource(vtt), 1, "Changed\n\nwith a gap");
    expect(result).toBe(vtt.replace("Second line\ncontinues", "Changed\nwith a gap"));
    expect(parseSubtitles(result).map(cue => cue.text)).toEqual(["Hello world", "Changed\nwith a gap"]);
  });

  test("new times keep the cue settings and the clock style of the file", () => {
    expect(setCueTimes(readCueSource(vtt), 0, 1.5, 2.25)).toContain("intro\n00:00:01.500 --> 00:00:02.250 align:start line:0\n");
    const changed = setCueTimes(readCueSource(srt), 1, 3723.5, 3724);
    expect(changed).toContain("2\r\n01:02:03,500 --> 01:02:04,000\r\nTwo");
    expect(changed.includes("\n") && !/[^\r]\n/.test(changed)).toBe(true);
  });

  test("SRT keeps its numbers in order after insert and removal", () => {
    const inserted = insertCueAfter(readCueSource(srt), 0, 2, 2.5, "New");
    expect(parseSubtitles(inserted).map(cue => cue.text)).toEqual(["One", "New", "Two", "Three"]);
    expect(inserted.match(/^\d+$/gm)).toEqual(["1", "2", "3", "4"]);
    const removed = removeCue(readCueSource(srt), 1);
    expect(parseSubtitles(removed).map(cue => cue.text)).toEqual(["One", "Three"]);
    expect(removed.match(/^\d+$/gm)).toEqual(["1", "2"]);
    expect(parseSubtitles(removeCue(readCueSource(srt), 2)).map(cue => cue.text)).toEqual(["One", "Two"]);
  });

  test("split and join", () => {
    const split = parseSubtitles(splitCue(readCueSource(vtt), 1, "Second line".length));
    // The time splits as the text: 11 of 21 characters of 2.5 seconds.
    expect(split.map(cue => cue.text)).toEqual(["Hello world", "Second line", "continues"]);
    expect(split[1].end).toBeCloseTo(5.31, 2);
    expect(split[2].start).toBeCloseTo(5.31, 2);
    expect(split[2].end).toBe(6.5);
    const joined = parseSubtitles(mergeCueWithNext(readCueSource(srt), 0));
    expect(joined.map(cue => [cue.start, cue.end, cue.text])).toEqual([[1, 4, "One\nTwo"], [5, 6, "Three"]]);
  });

  test("a space at the end of the text stays while the person types the next word", () => {
    const typed = setCueText(readCueSource(srt), 2, "Three ");
    expect(readCueSource(typed).cues[2].text).toBe("Three ");
    expect(readCueSource(setCueText(readCueSource(vtt), 1, "Second ")).cues[1].text).toBe("Second ");
  });

  test("an empty text keeps the cue valid", () => {
    expect(parseSubtitles(setCueText(readCueSource(srt), 0, "")).length).toBe(3);
  });

  test("thousands of cues read fast and the current cue is found", () => {
    const big = Array.from({ length: 5000 }, (_, idx) => `${idx + 1}\n${new Date(idx * 2000).toISOString().slice(11, 19)},000 --> ${new Date(idx * 2000 + 1500).toISOString().slice(11, 19)},500\nLine ${idx}\n`).join("\n");
    const begun = performance.now();
    const parsed = readCueSource(big);
    expect(parsed.cues.length).toBe(5000);
    expect(performance.now() - begun).toBeLessThan(200);
    expect(cueAt(parsed.cues, 4001)).toBe(2000);
    expect(cueAt(parsed.cues, 4001.9)).toBe(-1);
  });
});
