import { expect, test } from "bun:test";
import { mkdir, mkdtemp } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createConfigFile } from "../desktop/config-file.js";
import { openLibraryTables } from "../desktop/library-tables.js";
import { createMediaPlayer } from "../desktop/media.js";

async function withMedia(check) {
  await mkdir(resolve("tmp"), { recursive: true });
  const profile = await mkdtemp(join(resolve("tmp"), "media-storage-")), tables = await openLibraryTables(profile), disk = { full: false };
  const write = async (value, mediaIdOf) => { if (disk.full) throw new Error("The disk is full"); await tables.playback.write(value, mediaIdOf); };
  const media = await createMediaPlayer(profile, { tables: { ...tables, playback: { ...tables.playback, write } } });
  try { await check({ profile, media, disk }); }
  finally { await media.close(); }
}

test("retrying a failed save clears the storage error and keeps the previous settings until success", () => withMedia(async ({ profile, media, disk }) => {
  const speed = () => createConfigFile(profile).read().Shared.Speed;
  await media.command({ type: "speed", value: 1.25 });
  expect(speed()).toBe(1.25);
  disk.full = true;
  const failed = await media.command({ type: "speed", value: 1.5 });
  expect(failed.error?.code).toBe("storage");
  expect(speed()).toBe(1.25);

  disk.full = false;
  const recovered = await media.command({ type: "speed", value: 1.5 });
  expect(recovered.error).toBeNull();
  expect(speed()).toBe(1.5);
}));

test("a successful save retains unrelated playback errors", () => withMedia(async ({ profile, media }) => {
  await media.openPaths([join(profile, "notes.txt")]);
  const saved = await media.command({ type: "speed", value: 1.5 });
  expect(saved.error?.code).toBe("format");
  expect(saved.error?.name).toBe("notes.txt");
}));
