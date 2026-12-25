import { afterAll, expect, test } from "bun:test";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createKeyEnvelope, readEncryptedKind } from "@karatala/karatala-ts/encryption";
import { createLibraryFiles, libraryFileNames } from "../desktop/library-files.js";
import { createLibraryStore } from "../desktop/library-store.js";
import { createMediaPlayer } from "../desktop/media.js";

const root = join(tmpdir(), "Shravanam", "tests", `library-files-${process.pid}`);
afterAll(() => rm(root, { recursive: true, force: true }));
async function profile() { await mkdir(root, { recursive: true }); return mkdtemp(join(root, "profile-")); }
const newKey = async () => (await createKeyEnvelope("test password", { iterations: 100_000 })).dataKey;
const kind = async path => readEncryptedKind(await readFile(path));
const local = { key: "file-a", name: "Secret book.mp3", kind: "audio", file: { name: "Secret book.mp3", size: 512, lastModified: 1000 } };
async function openStore(directory, key) { const files = createLibraryFiles(directory); await files.setKey(key); return { files, store: await createLibraryStore(directory, files) }; }

test("a library with a key is stored encrypted and opens again only with the same key", async () => {
  const directory = await profile(), key = await newKey(), path = join(directory, "library.json");
  const { store } = await openStore(directory, key);
  const { mediaId } = await store.bindLocal(local);
  await store.put("note", { targetId: mediaId, text: "Private note text", time: 5 });
  const stored = await readFile(path);
  expect(readEncryptedKind(stored)).toBe("chunked");
  expect(stored.includes("Secret book")).toBe(false);
  expect(stored.includes("Private note text")).toBe(false);
  expect((await readdir(directory)).sort()).toEqual(["library.json"]);
  const reopened = (await openStore(directory, key)).store;
  expect(reopened.snapshot().records.some(record => record.kind === "note" && record.value.text === "Private note text")).toBe(true);
});

test("an encrypted library that cannot be opened stops the start and is never replaced by a new library", async () => {
  const directory = await profile(), key = await newKey(), path = join(directory, "library.json");
  const { store } = await openStore(directory, key);
  await store.bindLocal(local);
  const saved = await readFile(path);
  // No key: the library is locked.
  await expect(createLibraryStore(directory)).rejects.toMatchObject({ code: "locked" });
  // The key of another installation.
  await expect(openStore(directory, await newKey())).rejects.toMatchObject({ code: "data-damaged" });
  // One changed byte in the middle of the file.
  const damaged = Buffer.from(saved);
  damaged[Math.trunc(damaged.length / 2)] ^= 1;
  await writeFile(path, damaged);
  await expect(openStore(directory, key)).rejects.toMatchObject({ code: "data-damaged" });
  expect(Buffer.compare(await readFile(path), damaged)).toBe(0);
  // A cut file.
  await writeFile(path, saved.subarray(0, saved.length - 40));
  await expect(openStore(directory, key)).rejects.toMatchObject({ code: "data-damaged" });
  await writeFile(path, saved);
  expect((await openStore(directory, key)).store.snapshot().records.some(record => record.kind === "media")).toBe(true);
  expect(Buffer.compare(await readFile(path), saved)).toBe(0);
});

test("an encrypted file does not open under the name of another library file", async () => {
  const directory = await profile(), files = createLibraryFiles(directory);
  await files.setKey(await newKey());
  await files.write("progress.json", "{\"position\":1}");
  await copyFile(join(directory, "progress.json"), join(directory, "sleep.json"));
  expect(await files.read("progress.json")).toBe("{\"position\":1}");
  await expect(files.read("sleep.json")).rejects.toMatchObject({ code: "data-damaged" });
  expect(() => files.read("player.json")).toThrow();
});

test("a pass that is interrupted in the middle leaves every file readable, and a second run finishes it", async () => {
  const directory = await profile(), key = await newKey(), files = createLibraryFiles(directory);
  const texts = Object.fromEntries(libraryFileNames.map(name => [name, JSON.stringify({ name, text: "plain text of " + name })]));
  for (const name of libraryFileNames) await files.write(name, texts[name]);
  await writeFile(join(directory, "library.json.pending"), "old plain copy");
  await writeFile(join(directory, "playback.json.11111111-2222-3333-4444-555555555555.tmp"), "old plain copy");
  await writeFile(join(directory, "player.json.pending"), "not a library file");
  const stopAt = name => step => { if (step === name) throw new Error("power loss"); };
  const kinds = async () => Promise.all(libraryFileNames.map(name => kind(join(directory, name))));
  const readable = async source => { for (const name of libraryFileNames) expect(await source.read(name)).toBe(texts[name]); };

  // Turn on: the key is set first, then the pass stops before the third file.
  await files.setKey(key);
  await expect(files.convert(stopAt(libraryFileNames[2]))).rejects.toThrow("power loss");
  expect(await kinds()).toEqual(["chunked", "chunked", null, null, null]);
  await readable(files);
  // A new process with the same key reads the mixed state and finishes the pass.
  const restarted = createLibraryFiles(directory);
  await restarted.setKey(key);
  await readable(restarted);
  await restarted.convert();
  expect(await kinds()).toEqual(["chunked", "chunked", "chunked", "chunked", "chunked"]);
  await readable(restarted);
  expect((await readdir(directory)).sort()).toEqual([...libraryFileNames, "player.json.pending"].sort());
  const before = await Promise.all(libraryFileNames.map(async name => (await stat(join(directory, name))).mtimeMs));
  await restarted.convert();
  expect(await Promise.all(libraryFileNames.map(async name => (await stat(join(directory, name))).mtimeMs))).toEqual(before);

  // Turn off: the key still reads, new writes are plain, and the pass stops in the middle.
  await restarted.setKey(key, false);
  await expect(restarted.convert(stopAt(libraryFileNames[3]))).rejects.toThrow("power loss");
  expect(await kinds()).toEqual([null, null, null, "chunked", "chunked"]);
  await readable(restarted);
  const again = createLibraryFiles(directory);
  await again.setKey(key, false);
  await again.convert();
  expect(await kinds()).toEqual([null, null, null, null, null]);
  // Without a key every file opens now.
  await readable(createLibraryFiles(directory));
});

test("a save that runs during the pass is not lost and is not written plain", async () => {
  const directory = await profile(), key = await newKey(), files = createLibraryFiles(directory);
  await files.write("library.json", "old");
  await files.write("sleep.json", "old");
  await files.setKey(key);
  const pass = files.convert();
  const save = files.write("sleep.json", "new");
  await Promise.all([pass, save]);
  expect(await files.read("sleep.json")).toBe("new");
  expect(await kind(join(directory, "sleep.json"))).toBe("chunked");
  expect(await files.firstDamaged()).toBe(null);
});

class Player {
  constructor() { this.state = { time: 0, duration: 600, paused: true, speed: 1, loading: false, volume: 100 }; this.loaded = false; this.audioOnly = true; }
  async load(path, speed, position, autoplay) { this.loaded = true; Object.assign(this.state, { time: position, paused: !autoplay }); }
  async setAudioRate() {}
  async setAudioOnly() {}
  async request(command) { if (command[0] === "set_property" && command[1] === "pause") this.state.paused = command[2]; if (command[0] === "seek") this.state.time = command[1]; }
  async close() {}
}
async function until(check) { for (let attempt = 0; attempt < 250; attempt++) { if (await check()) return; await Bun.sleep(20); } throw new Error("The expected state did not appear"); }

test("the player keeps the library, playback state and the position journal encrypted and restores the position after a restart", async () => {
  const directory = await profile(), key = await newKey();
  const open = async () => { let engine; const files = createLibraryFiles(directory); await files.setKey(key); const media = await createMediaPlayer(directory, { files, autosave: { interval: 30, libraryInterval: 60000 }, mediaCache: null, Player: class extends Player { constructor() { super(); engine = this; } } }); return { media, engine }; };
  const recording = join(directory, "Secret talk.mp3");
  await writeFile(recording, "fixture");
  let { media, engine } = await open();
  try {
    await media.openPaths([recording]);
    for (const time of [1, 2, 3]) { engine.state.time = time; await Bun.sleep(120); }
    await until(async () => await kind(join(directory, "progress.json")).catch(() => null) === "chunked");
    for (const name of ["library.json", "playback.json", "progress.json"]) {
      const stored = await readFile(join(directory, name));
      expect(readEncryptedKind(stored)).toBe("chunked");
      expect(stored.includes("Secret talk")).toBe(false);
    }
  } finally { await media.close(); }
  ({ media, engine } = await open());
  try {
    await media.restoreLast();
    expect(media.snapshot().time).toBe(3);
    expect(JSON.stringify(media.snapshot()).includes("Secret talk")).toBe(true);
  } finally { await media.close(); }
  for (const name of await readdir(directory)) if (libraryFileNames.includes(name)) expect(await kind(join(directory, name))).toBe("chunked");
});
