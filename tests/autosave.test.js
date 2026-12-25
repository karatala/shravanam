import { expect, test } from "bun:test";
import { cp, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { databaseName } from "../desktop/library-database.js";
import { createMediaPlayer } from "../desktop/media.js";
import { stateFile } from "./open-library.ts";

class Player {
  constructor() { this.state = { time: 0, duration: 600, paused: true, speed: 1, loading: false, volume: 100 }; this.loaded = false; this.audioOnly = true; }
  async load(path, speed, position, autoplay) { this.loaded = true; Object.assign(this.state, { time: position, paused: !autoplay }); }
  async setAudioRate() {}
  async setAudioOnly() {}
  async request(command) { if (command[0] === "set_property" && command[1] === "pause") this.state.paused = command[2]; if (command[0] === "seek") this.state.time = command[1]; }
  async close() {}
}
const exists = path => stat(path).then(() => true, () => false);
const json = async path => JSON.parse(await readFile(path, "utf8"));
const changed = async path => { const info = await stat(path); return `${info.mtimeMs}:${info.size}:${info.ino}`; };
async function until(check) { for (let attempt = 0; attempt < 250; attempt++) { if (await check()) return; await Bun.sleep(20); } throw new Error("The expected state did not appear"); }

async function fixture(check, autosave = { interval: 30, libraryInterval: 60000 }) {
  const profile = await mkdtemp(join(tmpdir(), "shravanam-autosave-"));
  const open = async folder => { let engine; const media = await createMediaPlayer(folder, { autosave, Player: class extends Player { constructor() { super(); engine = this; } } }); return { media, engine }; };
  const { media, engine } = await open(profile);
  try {
    const path = join(profile, "talk.mp3");
    await writeFile(path, "fixture");
    const opened = await media.openPaths([path]);
    // The place is saved in tenths of a second.
    const progress = async folder => { const sql = new Database(join(folder, databaseName), { readonly: true }); try { const row = sql.query("SELECT pos, duration FROM media").get(); return { position: row.pos / 10, duration: row.duration }; } finally { sql.close(); } };
    await check({ profile, media, engine, open, progress, files: { library: join(profile, databaseName), config: join(profile, "config.ini"), journal: stateFile(profile, "progress.json") } });
  } finally { await media.close(); await rm(profile, { recursive: true, force: true }); }
}

test("the timer writes nothing while playback is paused and nothing changed", () => fixture(async ({ media, files }) => {
  await media.command({ type: "pause", value: true });
  await Bun.sleep(150);
  const before = [await changed(files.library), await changed(files.config)];
  await Bun.sleep(400);
  expect([await changed(files.library), await changed(files.config)]).toEqual(before);
  expect(await exists(files.journal)).toBe(false);
}));

test("while a recording plays the timer keeps the library file and saves the position beside it", () => fixture(async ({ profile, media, engine, open, progress, files }) => {
  await Bun.sleep(100);
  const before = await changed(files.library);
  for (const time of [1, 2, 3]) { engine.state.time = time; await Bun.sleep(120); }
  await until(async () => await exists(files.journal) && (await json(files.journal)).progress?.position === 3);
  expect(await changed(files.library)).toBe(before);
  expect((await progress(profile)).position).toBe(0);
  expect((await json(files.journal)).history.value).toMatchObject({ mediaId: media.snapshot().libraryMediaId, to: 3 });
  // A copy of the profile at this moment is what a crash leaves on disk.
  const crashed = await mkdtemp(join(tmpdir(), "shravanam-autosave-crash-"));
  try {
    await cp(profile, crashed, { recursive: true });
    const restarted = await open(crashed);
    try {
      expect(await progress(crashed)).toEqual({ position: 3, duration: 600 });
      const state = await restarted.media.libraryRequest({ type: "state" });
      expect(state.library.records.find(record => record.kind === "history").value.to).toBe(3);
      expect(await exists(stateFile(crashed, "progress.json"))).toBe(false);
    } finally { await restarted.media.close(); }
  } finally { await rm(crashed, { recursive: true, force: true }); }
  engine.state.time = 9;
  await media.command({ type: "pause", value: true });
  expect((await progress(profile)).position).toBe(9);
  expect(await exists(files.journal)).toBe(false);
}));

test("a crash after many quick changes does not lose the position, although the time of the last change is ahead of the clock", () => fixture(async ({ profile, media, engine, open, progress, files }) => {
  for (let count = 1; count <= 20; count++) { engine.state.time = count; await media.command({ type: "pause", value: count % 2 === 1 }); }
  const sql = new Database(files.library, { readonly: true });
  try { expect(sql.query("SELECT changed FROM media").get().changed).toBeGreaterThan(Date.now() / 1000 + 2); } finally { sql.close(); }
  engine.state.time = 77;
  await until(async () => await exists(files.journal) && (await json(files.journal)).progress?.position === 77);
  expect((await progress(profile)).position).toBe(20);
  const crashed = await mkdtemp(join(tmpdir(), "shravanam-autosave-ahead-"));
  try {
    await cp(profile, crashed, { recursive: true });
    const restarted = await open(crashed);
    try { expect((await progress(crashed)).position).toBe(77); } finally { await restarted.media.close(); }
  } finally { await rm(crashed, { recursive: true, force: true }); }
}));

test("the library gets the position of a playing recording after the longer interval", () => fixture(async ({ profile, engine, progress }) => {
  engine.state.time = 5;
  await until(async () => (await progress(profile)).position === 5);
}, { interval: 30, libraryInterval: 120 }));

test("a saved position that is older than the library is not applied on start", () => fixture(async ({ profile, media, engine, open, progress, files }) => {
  engine.state.time = 7;
  await until(async () => await exists(files.journal) && (await json(files.journal)).progress?.position === 7);
  const journal = await readFile(files.journal, "utf8");
  engine.state.time = 30;
  await media.command({ type: "pause", value: true });
  const copy = await mkdtemp(join(tmpdir(), "shravanam-autosave-stale-"));
  try {
    await cp(profile, copy, { recursive: true });
    await writeFile(stateFile(copy, "progress.json"), journal);
    const restarted = await open(copy);
    try { expect((await progress(copy)).position).toBe(30); expect(await exists(stateFile(copy, "progress.json"))).toBe(false); }
    finally { await restarted.media.close(); }
  } finally { await rm(copy, { recursive: true, force: true }); }
}));