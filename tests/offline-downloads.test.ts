import { expect, test } from "bun:test";
import { defaultDownloadPreferences, mediaCachePolicy, groupDownloads, removableDownloads, validDownloadCommand } from "../src/offline-downloads";

test("offline removal excludes favorites, opened media and unfinished jobs", () => {
  const items = [
    { id: "dQw4w9WgXcQ-audio", status: "ready" },
    { id: "dQw4w9WgXcQ-video-720", status: "ready", favorite: true },
    { id: "dQw4w9WgXcQ-video-480", status: "cancelled" },
    { id: "dQw4w9WgXcQ-video-1080", status: "downloading" },
  ];
  expect(defaultDownloadPreferences.autoAudio).toBe(true);
  expect(mediaCachePolicy).toEqual({ audioFormat: "bestaudio[protocol=https]/best[protocol=https]", cacheBytes: 4294967296, keepDays: 14, saveAfterSeconds: 30 });
  expect(removableDownloads(items, items[3].id, items[0].id).map(item => item.id)).toEqual([items[2].id]);
  expect(removableDownloads(items, null, null, [items[0].id, items[1].id]).map(item => item.id)).toEqual([items[0].id]);
  expect(removableDownloads(items.map(item => ({ ...item, sourceId: "opened" })), null, null, undefined, "opened")).toEqual([]);
});

test("offline commands reject unsafe identities, empty removal and duplicate selection", () => {
  expect(validDownloadCommand({ type: "favorite", id: "dQw4w9WgXcQ-audio", value: true })).toBe(true);
  expect(validDownloadCommand({ type: "auto-audio", value: false })).toBe(true);
  expect(validDownloadCommand({ type: "files", action: "trash", ids: ["dQw4w9WgXcQ-audio", "site-0123456789abcdef01234567-audio"] })).toBe(true);
  expect(validDownloadCommand({ type: "files", action: "delete", ids: ["dQw4w9WgXcQ-audio"] })).toBe(false);
  for (const ids of [[], ["../file"], ["dQw4w9WgXcQ-audio", "dQw4w9WgXcQ-audio"]]) expect(validDownloadCommand({ type: "files", action: "purge", ids })).toBe(false);
  expect(validDownloadCommand({ type: "favorite", id: "dQw4w9WgXcQ-audio", value: "true" })).toBe(false);
});

test("audio and video copies share one source heading without repeating the recording name", () => {
  const audio = { sourceId: "source", title: "Recording", id: "audio" }, video = { ...audio, id: "video" };
  expect(groupDownloads([audio, video])).toEqual([{ sourceId: "source", title: "Recording", items: [audio, video] }]);
});
