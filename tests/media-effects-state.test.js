import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMediaPlayer } from "../desktop/media.js";
import { defaultAudioEffects } from "../src/audio-effects.ts";

test("the playback state follows saved audio effects of the current recording without a stale or shared copy", async () => {
  const profile = await mkdtemp(join(tmpdir(), "shravanam-effects-state-"));
  class Player {
    constructor() { this.state = { time: 0, duration: 600, paused: true, speed: 1, loading: false, volume: 100 }; this.loaded = false; this.audioOnly = true; this.applied = []; }
    async load() { this.loaded = true; }
    async setAudioRate() {}
    async setAudioEffects(value) { this.applied.push(value); }
    async setAudioOnly() {}
    async request() {}
    async close() {}
  }
  const media = await createMediaPlayer(profile, { Player });
  try {
    const paths = [join(profile, "first.mp3"), join(profile, "second.mp3")];
    for (const path of paths) await writeFile(path, path);
    const opened = await media.openPaths(paths);
    const firstId = opened.currentId, secondId = opened.items.find(item => item.id !== firstId).id;
    expect(opened.audioEffects).toEqual({ ...defaultAudioEffects, tapeRate: 100 });
    opened.audioEffects.equalizer.low = 99;
    expect(media.snapshot().audioEffects.equalizer.low).toBe(defaultAudioEffects.equalizer.low);
    const settings = { ...structuredClone(defaultAudioEffects), tapeRate: 96, equalizer: { ...defaultAudioEffects.equalizer, enabled: true, low: 3 } };
    await media.libraryRequest({ type: "command", command: { type: "save", kind: "audio-effects", value: { mediaId: opened.libraryMediaId, settings } } });
    expect(media.snapshot()).toMatchObject({ audioEffects: settings, tapeRate: 96 });
    const other = await media.command({ type: "select", id: secondId });
    expect(other).toMatchObject({ audioEffects: { ...defaultAudioEffects, tapeRate: 100 }, tapeRate: 100 });
    expect((await media.command({ type: "select", id: firstId })).audioEffects).toEqual(settings);
  } finally { await media.close(); await rm(profile, { recursive: true, force: true }); }
});