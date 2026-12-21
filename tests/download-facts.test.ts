import { expect, test } from "bun:test";
import { checkedDownloadFacts, downloadFactsLabel, parseDownloadFormatFacts } from "../src/download-facts";

test("ready download labels show actual size and selected format without inventing a requested resolution", () => {
  expect(downloadFactsLabel({ bytes: 12400000, height: 720, audioBitrateKbps: 127.7 })).toBe("12.4 MB · 720p · 128 kbps");
  expect(downloadFactsLabel({ bytes: 12400000 }, true)).toBe("12.4 МБ");
  expect(downloadFactsLabel({})).toBe("");
  expect(downloadFactsLabel({ bytes: 1000000, quality: 1080 } as { bytes: number })).toBe("1.0 MB");
});

test("bounded primitive extractor facts omit absent or invalid values", () => {
  expect(parseDownloadFormatFacts("FACTS:720|128.5")).toEqual({ height: 720, audioBitrateKbps: 128.5 });
  expect(parseDownloadFormatFacts("FACTS:NA|128")).toEqual({ audioBitrateKbps: 128 });
  expect(parseDownloadFormatFacts("FACTS:null|NA")).toEqual({});
  expect(parseDownloadFormatFacts("FACTS:https://example.com/video|128")).toEqual({ audioBitrateKbps: 128 });
  expect(parseDownloadFormatFacts("FACTS:720|128|secret")).toEqual({ height: 720, audioBitrateKbps: 128 });
  expect(parseDownloadFormatFacts("FACTS:NA|128|3725.4")).toEqual({ audioBitrateKbps: 128, duration: 3725.4 });
  expect(parseDownloadFormatFacts("FACTS:720|128|3725|extra")).toEqual({});
  expect(checkedDownloadFacts({ duration: -5 })).toEqual({});
  expect(checkedDownloadFacts({ bytes: -1, height: 999999, audioBitrateKbps: Infinity })).toEqual({});
});
