import { expect, test } from "bun:test";
import { youtubeAddress } from "../src/youtube-address";
import { canonicalTransferUrl } from "../src/transfer-queue";
import { browserDownloadUrl } from "../src/download-choice";
import { sourceFileId } from "../src/source-file-id";
import { youtubeSource } from "../desktop/youtube.js";
import table from "./fixtures/youtube-addresses.json";

const cases = table.cases as { input: string; videoId: string | null; start?: number }[];

test("every parser of a single YouTube video link agrees with the shared example table", () => {
  expect(cases.length).toBeGreaterThan(40);
  for (const { input, videoId, start } of cases) {
    const url = videoId ? `https://www.youtube.com/watch?v=${videoId}` : null;
    expect([input, youtubeAddress(input)]).toEqual([input, videoId ? { videoId, url, ...(start === undefined ? {} : { start }) } : null]);
    expect([input, browserDownloadUrl(input)]).toEqual([input, url]);
    expect([input, sourceFileId(input)?.startsWith("yt_") ? sourceFileId(input) : null]).toEqual([input, videoId ? `yt_${videoId}` : null]);
    if (videoId) {
      expect(canonicalTransferUrl(input)).toBe(url!);
      expect(youtubeSource(input)).toMatchObject({ videoId, url, start });
    } else {
      expect(() => canonicalTransferUrl(input)).toThrow();
      expect(() => youtubeSource(input)).toThrow("Invalid YouTube link");
    }
  }
});

test("different links to one video give one canonical address and one desktop key", () => {
  const accepted = cases.filter(item => item.videoId === "dQw4w9WgXcQ");
  expect(new Set(accepted.map(item => canonicalTransferUrl(item.input))).size).toBe(1);
  expect(new Set(accepted.map(item => youtubeSource(item.input).id)).size).toBe(1);
  expect(youtubeAddress(canonicalTransferUrl(accepted[0].input))).toEqual({ videoId: "dQw4w9WgXcQ", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
});

test("text that is not a link string is refused without an error", () => {
  for (const value of [null, undefined, 5, {}, "https://www.youtube.com/watch?v=dQw4w9WgXcQ&x=" + "a".repeat(2048)]) expect(youtubeAddress(value)).toBeNull();
});