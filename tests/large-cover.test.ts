import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { coverNeedsUpgrade, largeCover } from "../src/large-cover";
import { coverCacheEviction, coverCacheName } from "../src/cover-cache";
import { createCoverCache } from "../desktop/cover-cache.js";
import { validLibraryRequest } from "../src/library-client";
import { importYouTubeRecords, metadataOptions } from "../src/youtube-library";
import { extractLibraryMetadata, fetchYouTubeCover } from "../desktop/youtube.js";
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

// The library keeps only the 320 px cover: 720 or max covers in it fill the 16 MiB library limit after about 70 to 100 recordings. The large cover is a cache file of the device.
test("no library import path asks for a cover larger than 320 px", async () => {
  expect(metadataOptions.artwork.urlTemplates.normal).toEqual(["https://i.ytimg.com/vi/{id}/mqdefault.jpg"]);
  const asked: string[] = [];
  const fakeFetch = (async (address: string) => { asked.push(address); return new Response(null, { status: 404 }); }) as unknown as typeof fetch;
  const videoId = "jNQXAC9IVRw";
  await mkdir(resolve("tmp"), { recursive: true });
  const temporaryRoot = await mkdtemp(join(resolve("tmp"), "library-cover-"));
  // A request that tries to pass a larger quality must still take the normal cover.
  await extractLibraryMetadata(`https://www.youtube.com/watch?v=${videoId}`, "en", undefined, { coverQuality: "max" } as Record<string, unknown>, {
    temporaryRoot, findDownloader: async () => "yt-dlp",
    fetchCover: (id: string, signal: AbortSignal | undefined, ...rest: unknown[]) => fetchYouTubeCover(id, signal, fakeFetch, ...(rest.slice(1) as [string?])),
    execFile: (_executable: string, args: string[], _options: unknown, done: (problem: Error | null, output?: string) => void) => { done(null, args.includes("--write-subs") ? "" : JSON.stringify({ id: videoId, description: "", chapters: [], duration: 10 })); },
  });
  expect(asked.length).toBeGreaterThan(0);
  expect(asked.every(address => address.endsWith("/mqdefault.jpg"))).toBe(true);
  // Android: the library import of YouTubeLibraryMetadata.extract takes the normal templates only.
  const android = await readFile("native/android/player/src/main/java/org/karatala/shravanam/player/YouTubeLibraryMetadata.java", "utf8");
  const libraryCovers = [...android.matchAll(/Object thumbnail = cover\(([^;]+)\);/g)].map(match => match[1]);
  expect(libraryCovers).toEqual(['source.videoId, options.getJSONObject("artwork"), "normal"']);
});