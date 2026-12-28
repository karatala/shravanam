import { expect, test } from "bun:test";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { storageUsage } from "../desktop/storage-usage.js";
import { formatStorageBytes, libraryCounts, readStorageUsage, storageTotal } from "../src/storage-usage";
import type { Library } from "../src/data/model";

test("the desktop host measures the parts of the profile folder", async () => {
  const profile = await mkdtemp(join(tmpdir(), "shravanam-usage-"));
  await writeFile(join(profile, "shravanam.db"), new Uint8Array(1000));
  await writeFile(join(profile, "shravanam.db-wal"), new Uint8Array(200));
  await writeFile(join(profile, "config.ini"), new Uint8Array(30));
  for (const [folder, bytes] of [["covers", 400], ["subs", 50], ["downloads/a1", 5000], ["media-cache", 700], ["transcription-cache", 300], ["models/custom", 9000]] as const) {
    await mkdir(join(profile, folder), { recursive: true });
    await writeFile(join(profile, folder, "file.bin"), new Uint8Array(bytes));
  }
  const usage = readStorageUsage(await storageUsage(profile));
  expect(usage.parts).toEqual({ database: 1200, covers: 400, subtitles: 50, downloads: 5000, cache: 1000, models: 9000, other: 30 });
  expect(storageTotal(usage)).toBe(16680);
  expect(usage.freeBytes).toBeGreaterThan(0);
});

test("an answer of a host keeps only known parts with correct sizes", () => {
  expect(readStorageUsage({ parts: { database: 5, secret: 9, cache: -1, covers: "7" }, freeBytes: Number.NaN, usedBytes: 12 })).toEqual({ parts: { database: 5 }, usedBytes: 12 });
  expect(readStorageUsage(null)).toEqual({ parts: {} });
  expect(storageTotal({ parts: {}, usedBytes: 12 })).toBe(12);
});

test("sizes use megabytes below one gigabyte", () => {
  expect(formatStorageBytes(300000)).toBe("0.3 MB");
  expect(formatStorageBytes(37000000, true)).toBe("37 МБ");
  expect(formatStorageBytes(1200000000)).toBe("1.2 GB");
  expect(formatStorageBytes(64000000000, true)).toBe("64 ГБ");
});

test("the library counts separate recordings in Trash", () => {
  const record = (kind: string, id: string, value: object) => ({ id, kind, updatedAt: 1, value });
  const library = { schemaVersion: 1, records: [record("media", "m-a", {}), record("media", "m-b", {}), record("recording-state", "s-b", { mediaId: "m-b", trashed: true }), record("recording-state", "s-a", { mediaId: "m-a", trashed: false }), record("playlist", "p-a", {}), record("bookmark", "b-a", {}), record("text", "t-a", {}), record("text", "t-b", {})] } as unknown as Library;
  expect(libraryCounts(library)).toEqual({ recordings: 1, trashed: 1, playlists: 1, bookmarks: 1, notes: 0, texts: 2, chapters: 0, history: 0 });
  expect(libraryCounts(null).recordings).toBe(0);
});
