import { expect, test } from "bun:test";
import { browserDownloadUrl, defaultDownloadChoice, downloadChoiceKey, matchingDownloadPreview, readDownloadChoice, saveDownloadChoice } from "../src/download-choice";
import { validSourceCommand } from "../src/sources";

test("download choices retain the last audio/video and video quality without portable data", () => {
  const saved = new Map<string, string>();
  const storage = { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => { saved.set(key, value); } };
  expect(readDownloadChoice(storage)).toEqual(defaultDownloadChoice);
  saveDownloadChoice({ audioOnly: false, quality: 1080 }, storage);
  expect(readDownloadChoice(storage)).toEqual({ audioOnly: false, quality: 1080 });
  storage.setItem(downloadChoiceKey, '{"audioOnly":true,"quality":9999}');
  expect(readDownloadChoice(storage)).toEqual(defaultDownloadChoice);
  expect(readDownloadChoice({ getItem() { throw new Error("Unavailable storage"); } })).toEqual(defaultDownloadChoice);
  expect(() => saveDownloadChoice(defaultDownloadChoice, { setItem() { throw new Error("Unavailable storage"); } })).not.toThrow();
});

test("size preview belongs to the selected recording and format, with bounded preview commands", () => {
  const url = browserDownloadUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLdemo&t=52");
  expect(url).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  expect(browserDownloadUrl("https://www.youtube.com/playlist?list=PLdemo")).toBeNull();
  expect(browserDownloadUrl("https://example.com/watch?v=dQw4w9WgXcQ")).toBeNull();
  const choice = { audioOnly: false, quality: 720 };
  const preview = { ...choice, url: "https://youtu.be/dQw4w9WgXcQ", bytes: 12000000 };
  expect(matchingDownloadPreview(preview, url, choice)).toBe(true);
  expect(matchingDownloadPreview(preview, url, { ...choice, quality: 1080 })).toBe(false);
  expect(matchingDownloadPreview({ ...preview, audioOnly: true }, url, { audioOnly: true, quality: 1080 })).toBe(true);
  expect(matchingDownloadPreview(preview, "https://www.youtube.com/watch?v=abcdefghijk", choice)).toBe(false);
  expect(validSourceCommand({ type: "preview-download", url: url!, ...choice })).toBe(true);
  expect(validSourceCommand({ type: "preview-download", url: url!, audioOnly: true, quality: 9999 })).toBe(false);
});
