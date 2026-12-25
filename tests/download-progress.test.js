import { expect, spyOn, test } from "bun:test";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createMediaPlayer } from "../desktop/media.js";
import { MpvPlayer } from "../desktop/mpv.js";
import { youtubeSource } from "../desktop/youtube.js";
import { closeLibraryStore, openLibraryStore } from "./open-library.ts";

test("downloaded copies share source progress and restore locally without a network request", async () => {
  await mkdir(resolve("tmp"), { recursive: true });
  const profile = await mkdtemp(join(resolve("tmp"), "download-progress-"));
  const path = join(profile, "saved.m4a");
  await writeFile(path, "local fixture");
  const source = youtubeSource("https://youtu.be/dQw4w9WgXcQ");
  const library = await openLibraryStore(profile);
  await library.saveProgress(await library.bindSource({ key: source.id, url: source.url, title: "Saved source title" }), 42, 120, false);
  closeLibraryStore(profile);
  const loads = [];
  const loading = spyOn(MpvPlayer.prototype, "load").mockImplementation(async function(path, speed, position, autoplay) {
    loads.push({ path, speed, position, autoplay });
    this.loaded = true; this.state = { time: position, duration: 120, speed, paused: !autoplay, loading: false };
  });
  let media;
  try {
    media = await createMediaPlayer(profile);
    await media.openDownloaded(path, source.url, true, "Saved source title");
    expect(loads[0]).toMatchObject({ path, position: 42, autoplay: true });
    await media.close();
    media = await createMediaPlayer(profile);
    await media.restoreLast();
    expect(loads[1]).toMatchObject({ path, position: 42, autoplay: false });
    expect(media.snapshot().paused).toBe(true);
    const { library } = await media.libraryRequest({ type: "state" });
    expect(library.records.filter(record => record.kind === "media").map(record => record.value.title)).toEqual(["Saved source title"]);
  } finally { await media?.close(); loading.mockRestore(); }
});
