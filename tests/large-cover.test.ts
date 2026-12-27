import { expect, test } from "bun:test";
import { coverNeedsUpgrade, upgradeCover } from "../src/cover-upgrade";
import { validLibraryRequest } from "../src/library-client";

const sizes: Record<string, { width: number; height: number }> = { old: { width: 320, height: 180 }, better: { width: 1280, height: 720 }, same: { width: 320, height: 180 }, own: { width: 600, height: 600 } };
const measure = async (dataUrl: string) => sizes[dataUrl];

test("only automatic YouTube sizes below the chosen quality need a better cover", () => {
  expect(coverNeedsUpgrade({ width: 320, height: 180 }, "720")).toBe(true);
  expect(coverNeedsUpgrade({ width: 640, height: 480 }, "max")).toBe(true);
  expect(coverNeedsUpgrade({ width: 320, height: 180 }, "normal")).toBe(false);
  expect(coverNeedsUpgrade({ width: 1280, height: 720 }, "720")).toBe(false);
  expect(coverNeedsUpgrade({ width: 600, height: 600 }, "720")).toBe(false);
});

test("the old cover stays until a larger picture arrives, and failures stay silent", async () => {
  const saved: string[] = [];
  const save = async (dataUrl: string) => { saved.push(dataUrl); };
  expect(await upgradeCover("old", "720", async () => "better", save, measure)).toBe(true);
  expect(await upgradeCover("old", "720", async () => "same", save, measure)).toBe(false);
  expect(await upgradeCover("old", "720", async () => null, save, measure)).toBe(false);
  expect(await upgradeCover("old", "720", async () => { throw new Error("offline"); }, save, measure)).toBe(false);
  let asked = false;
  expect(await upgradeCover("own", "720", async () => { asked = true; return "better"; }, save, measure)).toBe(false);
  expect(asked).toBe(false);
  expect(saved).toEqual(["better"]);
});

test("the cover request names only a recording", () => {
  expect(validLibraryRequest({ type: "youtube-cover", mediaId: "yt-abc" })).toBe(true);
  expect(validLibraryRequest({ type: "youtube-cover", mediaId: "yt-abc", url: "https://example.com" })).toBe(false);
  expect(validLibraryRequest({ type: "youtube-cover", mediaId: "../x" })).toBe(false);
});
