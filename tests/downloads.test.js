import { expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, symlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { checkedDownloadPath, createDownloads, downloadFormat } from "../desktop/downloads.js";
import { resolveSite } from "../desktop/site-media.js";
import { youtubeSource } from "../desktop/youtube.js";
import { mediaCachePolicy } from "../src/offline-downloads.ts";

test("download formats are bounded and do not accept page-supplied selectors", () => {
  expect(downloadFormat(true, 720)).toBe(mediaCachePolicy.audioFormat);
  expect(downloadFormat(false, 480)).toContain("height<=480");
  expect(() => downloadFormat(false, "bestvideo")).toThrow();
  expect(() => downloadFormat("false", 1080)).toThrow();
});

test("failed downloads retain their actionable error after host restart", async () => {
  await mkdir(resolve("tmp"), { recursive: true });
  const profile = await mkdtemp(join(resolve("tmp"), "download-errors-"));
  const source = youtubeSource("https://youtu.be/dQw4w9WgXcQ");
  const id = createHash("sha256").update([source.id, false, 720].join("\0")).digest("hex");
  const error = "Install ffmpeg and retry. / Установите ffmpeg и повторите попытку.";
  await writeFile(join(profile, "downloads.json"), JSON.stringify([{ id, url: source.url, name: "Video", audioOnly: false, quality: 720, status: "failed", error }]));
  const downloads = await createDownloads(profile, {});
  try { expect(downloads.snapshot()[0]).toMatchObject({ status: "failed", error }); }
  finally { await downloads.close(); }
});

test("ready copies retain actual format facts and refresh size from the checked local file", async () => {
  await mkdir(resolve("tmp"), { recursive: true });
  const profile = await mkdtemp(join(resolve("tmp"), "download-facts-"));
  const source = youtubeSource("https://youtu.be/dQw4w9WgXcQ");
  const id = createHash("sha256").update([source.id, false, 1080].join("\0")).digest("hex");
  await mkdir(join(profile, "downloads", id), { recursive: true });
  await writeFile(join(profile, "downloads", id, "media.mkv"), "checked fixture");
  await writeFile(join(profile, "downloads.json"), JSON.stringify([{ id, url: source.url, name: "Video", audioOnly: false, quality: 1080, filename: `${id}/media.mkv`, status: "ready", bytes: 1, height: 720, audioBitrateKbps: 128 }]));
  const downloads = await createDownloads(profile, {});
  try {
    expect(downloads.snapshot()[0]).toMatchObject({ bytes: 15, height: 720, audioBitrateKbps: 128, quality: 1080 });
    expect(downloads.snapshot()[0]).not.toHaveProperty("filename");
  } finally { await downloads.close(); }
});

test("site recordings download over HTTPS into their private folder", async () => {
  await mkdir(resolve("tmp"), { recursive: true });
  const profile = await mkdtemp(join(resolve("tmp"), "download-site-"));
  const original = globalThis.fetch, registered = [];
  globalThis.fetch = async (url, options) => {
    if (url !== "https://example.org/show/episode-1.mp3") return new Response("missing", { status: 404 });
    if (options.headers.range === "bytes=0-0") return new Response("I", { status: 206, headers: { "content-type": "audio/mpeg" } });
    return new Response("ID3 fixture", { status: 200, headers: { "content-type": "audio/mpeg", "content-length": "11" } });
  };
  const downloads = await createDownloads(profile, { registerDownloaded: async (path, url) => registered.push(url) }, undefined, { resolveSite: (source, signal, options) => resolveSite(source, signal, { ...options, lookup: async () => [] }) });
  try {
    await downloads.download("https://example.org/show/episode-1.mp3", true, 720);
    for (let attempt = 0; attempt < 100 && downloads.snapshot()[0]?.status !== "ready"; attempt++) await Bun.sleep(20);
    expect(downloads.snapshot()[0]).toMatchObject({ status: "ready", bytes: 11, url: "https://example.org/show/episode-1.mp3" });
    expect(registered).toEqual(["https://example.org/show/episode-1.mp3"]);
  } finally { globalThis.fetch = original; await downloads.close(); }
});

test("download paths must resolve to a media file inside the owned directory", async () => {
  await mkdir(resolve("tmp"), { recursive: true });
  const fixture = await mkdtemp(join(resolve("tmp"), "download-paths-"));
  const root = join(fixture, "downloads");
  await mkdir(join(root, "entry"), { recursive: true });
  const media = join(root, "entry", "media.m4a");
  await writeFile(media, "fixture");
  const outside = join(fixture, "outside.m4a");
  await writeFile(outside, "outside");
  expect(await checkedDownloadPath(root, "entry/media.m4a")).toBe(await realpath(media));
  await expect(checkedDownloadPath(root, "../outside.m4a")).rejects.toThrow();
  await expect(checkedDownloadPath(root, outside)).rejects.toThrow();
  if (process.platform !== "win32") {
    await symlink(outside, join(root, "entry", "escape.m4a"));
    await expect(checkedDownloadPath(root, "entry/escape.m4a")).rejects.toThrow();
  }
});
