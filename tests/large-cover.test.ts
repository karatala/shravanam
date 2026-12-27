import { expect, test } from "bun:test";
import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { coverNeedsUpgrade, largeCover } from "../src/large-cover";
import { coverCacheEviction, coverCacheName } from "../src/cover-cache";
import { createCoverCache } from "../desktop/cover-cache.js";
import { validLibraryRequest } from "../src/library-client";
import { importYouTubeRecords } from "../src/youtube-library";
import { validateLibrary, type LibraryRecord } from "../src/data/model";

const sizes: Record<string, { width: number; height: number }> = { small: { width: 320, height: 180 }, large: { width: 1280, height: 720 }, same: { width: 320, height: 180 }, own: { width: 600, height: 600 } };
const measure = async (dataUrl: string) => sizes[dataUrl];

test("only automatic YouTube sizes below the chosen quality need the large cover", () => {
  expect(coverNeedsUpgrade({ width: 320, height: 180 }, "720")).toBe(true);
  expect(coverNeedsUpgrade({ width: 640, height: 480 }, "max")).toBe(true);
  expect(coverNeedsUpgrade({ width: 320, height: 180 }, "normal")).toBe(false);
  expect(coverNeedsUpgrade({ width: 1280, height: 720 }, "720")).toBe(false);
  expect(coverNeedsUpgrade({ width: 600, height: 600 }, "720")).toBe(false);
});

test("Player gets the large cover only when it is larger; own covers, offline and normal quality keep the saved one", async () => {
  expect(await largeCover("small", "720", async () => "large", measure)).toBe("large");
  expect(await largeCover(undefined, "720", async () => "large", measure)).toBe("large");
  expect(await largeCover("small", "720", async () => "same", measure)).toBeNull();
  expect(await largeCover("small", "720", async () => null, measure)).toBeNull();
  expect(await largeCover("small", "720", async () => { throw new Error("offline"); }, measure)).toBeNull();
  let asked = false;
  expect(await largeCover("own", "720", async () => { asked = true; return "large"; }, measure)).toBeNull();
  expect(await largeCover("small", "normal", async () => { asked = true; return "large"; }, measure)).toBeNull();
  expect(asked).toBe(false);
});

test("the cover cache keeps a file per source and quality, reuses it offline and removes the least used first", async () => {
  expect(coverCacheName("jNQXAC9IVRw", "720")).toBe("jNQXAC9IVRw-720.cover");
  expect(coverCacheName("jNQXAC9IVRw", "normal")).toBeNull();
  expect(coverCacheName("../escape00", "max")).toBeNull();
  expect(coverCacheEviction([{ name: "old", size: 40, used: 1 }, { name: "new", size: 40, used: 3 }, { name: "mid", size: 40, used: 2 }], 90)).toEqual(["old"]);
  const profile = await mkdtemp(join(tmpdir(), "shravanam-cover-cache-"));
  const asked: string[] = [];
  let online = true;
  const cache = createCoverCache(profile, { fetchCover: async (_videoId: string, _signal: AbortSignal | undefined, _fetch: unknown, quality: string) => { asked.push(quality); return online ? `data:image/jpeg;base64,${quality}` : null; } });
  expect(await cache.get("jNQXAC9IVRw", "720")).toBe("data:image/jpeg;base64,720");
  online = false;
  expect(await cache.get("jNQXAC9IVRw", "720")).toBe("data:image/jpeg;base64,720");
  expect(await cache.get("jNQXAC9IVRw", "max")).toBeNull();
  expect(await cache.get("jNQXAC9IVRw", "normal")).toBeNull();
  online = true;
  expect(await cache.get("jNQXAC9IVRw", "max")).toBe("data:image/jpeg;base64,max");
  expect(asked).toEqual(["720", "max", "max"]);
  expect((await readdir(join(profile, "cover-cache"))).sort()).toEqual(["jNQXAC9IVRw-720.cover", "jNQXAC9IVRw-max.cover"]);
});

test("the cover request names only a recording", () => {
  expect(validLibraryRequest({ type: "youtube-cover", mediaId: "yt-abc" })).toBe(true);
  expect(validLibraryRequest({ type: "youtube-cover", mediaId: "yt-abc", url: "https://example.com" })).toBe(false);
  expect(validLibraryRequest({ type: "youtube-cover", mediaId: "../x" })).toBe(false);
});

test("700 YouTube recordings with 320 px covers pass the library check, and materials of one more still import", () => {
  // About 12 KiB for each cover; real 320x180 YouTube covers are usually 10 to 25 KiB.
  const cover = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(12 * 1024, 7)]).toString("base64")}`;
  const records: LibraryRecord[] = [];
  for (let idx = 0; idx <= 700; idx++) {
    const id = `media-${idx}`, videoId = `v${String(idx).padStart(10, "0")}`;
    records.push({ id: `source-${idx}`, kind: "source", updatedAt: 1, value: { title: `Recording ${idx}`, url: `https://www.youtube.com/watch?v=${videoId}`, sourceType: "video" } });
    records.push({ id, kind: "media", updatedAt: 1, value: { title: `Recording ${idx}`, mediaType: "audio", file: null, sourceId: `source-${idx}` } });
    if (idx < 700) records.push({ id: `cover-${idx}`, kind: "image", updatedAt: 1, value: { targetId: id, role: "cover", dataUrl: cover } });
  }
  const library = validateLibrary({ schemaVersion: 1, records });
  const added = importYouTubeRecords(library, "media-700", { videoId: "v0000000700", chapters: [{ start_time: 0, title: "One" }], subtitles: null, description: "Text", thumbnail: cover }, "en");
  expect(added.some(record => record.kind === "image")).toBe(true);
  expect(added.some(record => record.kind === "chapter")).toBe(true);
});
