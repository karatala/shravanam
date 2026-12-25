import { afterAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createLibraryExchange } from "../desktop/library-exchange.js";
import { linkSource, openLibraryTables } from "../desktop/library-tables.js";
import { createLibraryStore } from "../desktop/library-store.js";
import { createMediaPlayer } from "../desktop/media.js";
import { validExchangeCommand } from "../src/library-exchange.ts";
import { recordingStateId, trashTargets } from "../src/recording-trash.ts";

const url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ", other = "https://www.youtube.com/watch?v=aBcDeFgHiJk", password = "four words for tests";
const folders = [];
async function folder() { await mkdir(resolve("tmp"), { recursive: true }); const path = await mkdtemp(join(resolve("tmp"), "library-exchange-")); folders.push(path); return path; }
afterAll(async () => { for (const path of folders) await rm(path, { recursive: true, force: true }); });

function memorySecrets() { let saved = null; return { supported: true, load: async () => saved && Uint8Array.from(saved), store: async raw => { saved = Uint8Array.from(raw); }, remove: async () => { saved = null; }, get saved() { return saved; } }; }
/** The library of one device without a player. */
async function device(name, shared, { profile, secrets = memorySecrets() } = {}) {
  profile ??= await folder();
  const tables = await openLibraryTables(profile), library = await createLibraryStore(profile, undefined, tables), media = { busy: false, saveLibrary: async () => {}, joinDevices: async action => media.busy ? null : library.exchangeTables(saved => action(saved)) };
  await tables.config.save({ Sync: { Folder: shared, DeviceName: name } });
  const exchange = await createLibraryExchange(profile, { tables, media, secrets, iterations: 100_000 });
  return { profile, tables, library, media, exchange, secrets, sync: () => exchange.request({ type: "sync" }), async stop() { await exchange.close(); tables.close(); } };
}
async function pair() {
  const shared = await folder(), first = await device("first", shared), second = await device("second", shared);
  await first.sync();
  const { recoveryKey } = await first.exchange.request({ type: "set-password", password, remember: true });
  await first.sync(); await second.sync();
  await second.exchange.request({ type: "unlock", password, remember: true });
  await second.sync();
  return { shared, first, second, recoveryKey };
}
const values = (library, kind) => library.snapshot().records.filter(record => record.kind === kind).map(record => record.value);
const pixel = letter => `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(letter.repeat(40))]).toString("base64")}`;
const cover = library => library.snapshot().records.find(record => record.kind === "image");

test("nothing is written before a password is set, and the folder shows only names", async () => {
  const shared = await folder(), first = await device("first", shared);
  try {
    const online = await first.library.bindSource({ key: linkSource(url).id, url, title: "Private lecture" });
    await first.library.put("image", { targetId: online.mediaId, role: "cover", dataUrl: pixel("a") });
    await first.library.put("text", { targetId: online.mediaId, role: "subtitle", language: "en", original: "1\n00:00:01,000 --> 00:00:02,000\nPrivate words\n", edited: null, cues: [{ start: 1, end: 2, text: "Private words" }] });
    expect(await first.sync()).toMatchObject({ status: "new", problems: [] });
    expect(await readdir(shared)).toEqual([]);
    const reply = await first.exchange.request({ type: "set-password", password, remember: false });
    expect(reply.recoveryKey).toMatch(/^[0-9A-Z]{5}(-[0-9A-Z]{5}){10}$/);
    expect(await first.sync()).toMatchObject({ status: "open", problems: [] });
    expect((await readdir(join(shared, "sync"))).sort()).toEqual(["first.db", "library.key"]);
    const names = (await readdir(shared, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name));
    expect(names).toHaveLength(4);
    for (const name of names) { const bytes = await readFile(name); for (const word of ["Private", "SQLite", "PNG", password]) expect(bytes.includes(word)).toBe(false); }
    // The password and the recovery key are in no file of this device.
    for (const name of await readdir(first.profile, { recursive: true, withFileTypes: true })) if (name.isFile() && !name.name.startsWith("shravanam.db")) { const text = await readFile(join(name.parentPath, name.name), "latin1"); expect(text.includes(password)).toBe(false); expect(text.includes(reply.recoveryKey)).toBe(false); }
    expect(first.secrets.saved).toBeNull();
  } finally { await first.stop(); }
});

test("two devices get the recordings, covers, subtitles, edits and removals of each other", async () => {
  const { shared, first, second } = await pair();
  try {
    const online = await first.library.bindSource({ key: linkSource(url).id, url, title: "Lecture" });
    await first.library.put("bookmark", { mediaId: online.mediaId, time: 30, label: "Start" });
    const image = await first.library.put("image", { targetId: online.mediaId, role: "cover", dataUrl: pixel("a") });
    const words = await first.library.put("text", { targetId: online.mediaId, role: "subtitle", language: "en", original: "1\n00:00:01,000 --> 00:00:02,000\nHello\n", edited: null, cues: [{ start: 1, end: 2, text: "Hello" }] });
    await second.library.bindSource({ key: linkSource(other).id, url: other, title: "Second lecture" });
    await first.sync(); await second.sync(); await first.sync();
    for (const { library } of [first, second]) expect(values(library, "media").map(media => media.title).sort()).toEqual(["Lecture", "Second lecture"]);
    expect(values(second.library, "bookmark")).toMatchObject([{ time: 30, label: "Start" }]);
    expect(cover(second.library).value.dataUrl).toBe(pixel("a"));
    expect(values(second.library, "text").map(text => text.cues[0].text)).toEqual(["Hello"]);
    const before = second.exchange.state().merged;
    expect(await second.sync()).toMatchObject({ merged: before, problems: [] });

    // A later cover replaces the old one, and removed subtitles go away on the other device.
    await Bun.sleep(20);
    await first.library.put("image", { targetId: online.mediaId, role: "cover", dataUrl: pixel("b") }, image.id);
    await rm(join(first.profile, "subs", (await readdir(join(first.profile, "subs")))[0]));
    await first.sync(); await second.sync();
    expect(cover(second.library).value.dataUrl).toBe(pixel("b"));
    expect(values(second.library, "text")).toEqual([]);
    expect(words.id).toBeString();

    // A recording that is removed for ever leaves both devices and the folder.
    await second.library.put("recording-state", { mediaId: online.mediaId, trashed: true }, recordingStateId(online.mediaId));
    await second.library.purgeRecordings(trashTargets(second.library.snapshot()), undefined);
    await second.sync(); await first.sync(); await second.sync();
    for (const { library, profile } of [first, second]) { expect(values(library, "media").map(media => media.title)).toEqual(["Second lecture"]); expect(await readdir(join(profile, "covers"))).toEqual([]); }
    expect(await readdir(join(shared, "covers"))).toEqual([]);
    expect(await readdir(join(shared, "subs"))).toEqual([]);
  } finally { await first.stop(); await second.stop(); }
});

test("changes of other devices wait while a recording plays", async () => {
  const { first, second } = await pair();
  try {
    await first.library.bindSource({ key: linkSource(url).id, url, title: "Lecture" });
    await first.sync();
    second.media.busy = true;
    expect(await second.sync()).toMatchObject({ waitingForPause: true, problems: [] });
    expect(values(second.library, "media")).toEqual([]);
    second.media.busy = false;
    expect(await second.sync()).toMatchObject({ waitingForPause: false, merged: 1 });
    expect(values(second.library, "media")).toHaveLength(1);
  } finally { await first.stop(); await second.stop(); }
});

test("a damaged copy of another device changes nothing, and a new copy is read", async () => {
  const { shared, first, second } = await pair();
  try {
    await first.library.bindSource({ key: linkSource(url).id, url, title: "Lecture" });
    await first.sync();
    const path = join(shared, "sync", "first.db"), complete = await readFile(path);
    await writeFile(path, complete.subarray(0, complete.length - 100));
    const reply = await second.sync();
    expect(reply.problems).toHaveLength(1);
    expect(reply.problems[0]).toContain("sync/first.db");
    expect(values(second.library, "media")).toEqual([]);
    await writeFile(path, complete);
    expect((await second.sync()).problems).toEqual([]);
    expect(values(second.library, "media")).toHaveLength(1);
  } finally { await first.stop(); await second.stop(); }
});

test("a new installation with the old device name gets its library back", async () => {
  const { shared, first, second } = await pair();
  await first.library.bindSource({ key: linkSource(url).id, url, title: "Lecture" });
  await first.sync();
  await first.stop(); await second.stop();
  await rm(join(shared, "sync", "second.db"));
  const fresh = await device("first", shared);
  try {
    expect(await fresh.sync()).toMatchObject({ status: "locked" });
    await expect(fresh.exchange.request({ type: "unlock", password: "wrong", remember: true })).rejects.toThrow("The password is wrong");
    await fresh.exchange.request({ type: "unlock", password, remember: true });
    expect(await fresh.sync()).toMatchObject({ status: "open", problems: [] });
    expect(values(fresh.library, "media")).toMatchObject([{ title: "Lecture" }]);
  } finally { await fresh.stop(); }
});

test("a password change and a reset with the recovery key keep the other devices connected", async () => {
  const { shared, first, second, recoveryKey } = await pair();
  try {
    await first.exchange.request({ type: "change-password", current: password, next: "second password" });
    expect(await second.sync()).toMatchObject({ status: "open", problems: [] });
    await expect(second.exchange.request({ type: "change-password", current: password, next: "x" })).rejects.toThrow("The password is wrong");
    await second.exchange.request({ type: "reset-password", recoveryKey, password: "third password" });
    const third = await device("third", shared);
    try { await third.exchange.request({ type: "unlock", password: "third password", remember: false }); expect(await third.sync()).toMatchObject({ status: "open", remembered: false }); }
    finally { await third.stop(); }
    // The remembered key opens the folder after a restart. A device that does not remember it asks for the password.
    await second.stop();
    const again = await device("second", shared, second);
    try {
      expect(await again.sync()).toMatchObject({ status: "open", remembered: true });
      await again.exchange.request({ type: "remember", value: false, password: "" });
      expect(again.secrets.saved).toBeNull();
    } finally { await again.stop(); }
  } finally { await first.stop(); }
});

test("a missing key file comes back from a device that has it, and a new device waits for it", async () => {
  const { shared, first, second } = await pair(), path = join(shared, "sync", "library.key"), key = await readFile(path);
  try {
    await rename(path, `${path}.moved`);
    const third = await device("third", shared);
    try { expect(await third.sync()).toMatchObject({ status: "waiting" }); await expect(third.exchange.request({ type: "set-password", password, remember: false })).rejects.toThrow("not available now"); }
    finally { await third.stop(); }
    expect(await first.sync()).toMatchObject({ status: "open" });
    expect(Buffer.compare(await readFile(path), key)).toBe(0);
    await writeFile(path, "damaged");
    expect(await second.sync()).toMatchObject({ status: "key-damaged" });
    expect(await readFile(path, "utf8")).toBe("damaged");
  } finally { await first.stop(); await second.stop(); }
});

test("a new device name moves the snapshot, and two devices with one name are reported", async () => {
  const { shared, first, second } = await pair();
  try {
    await first.library.bindSource({ key: linkSource(url).id, url, title: "Lecture" });
    await first.sync();
    await expect(first.exchange.request({ type: "settings", device: "a/b", minutes: 60 })).rejects.toThrow("\"a/b\" cannot be a file name");
    await first.exchange.request({ type: "settings", device: "laptop", minutes: 30 });
    expect(await first.sync()).toMatchObject({ device: "laptop", minutes: 30 });
    expect((await readdir(join(shared, "sync"))).sort()).toEqual(["laptop.db", "library.key", "second.db"]);
    await second.exchange.request({ type: "settings", device: "laptop", minutes: 60 });
    await second.sync();
    expect((await first.sync()).problems[0]).toContain("also uses the name \"laptop\"");
    expect(values(second.library, "media")).toHaveLength(1);
  } finally { await first.stop(); await second.stop(); }
});

test("a restored library wins over the older state of other devices", async () => {
  const { first, second } = await pair();
  try {
    const online = await first.library.bindSource({ key: linkSource(url).id, url, title: "Lecture" });
    const old = first.library.snapshot(), media = old.records.find(record => record.id === online.mediaId);
    await first.library.put("media", { ...media.value, title: "Mistake" }, online.mediaId);
    await first.sync(); await second.sync();
    await first.library.replaceLibrary(old);
    await first.sync(); await second.sync(); await first.sync();
    for (const { library } of [first, second]) expect(values(library, "media").map(item => item.title)).toEqual(["Lecture"]);
  } finally { await first.stop(); await second.stop(); }
});

class Player {
  constructor() { this.state = { time: 0, duration: 600, paused: true, speed: 1, loading: false, volume: 100 }; this.loaded = false; this.audioOnly = true; }
  async load(path, speed, position, autoplay) { this.loaded = true; Object.assign(this.state, { time: position, paused: !autoplay }); }
  async setAudioRate() {}
  async setAudioOnly() {}
  async setAudioEffects() {}
  async request(command) { if (command[0] === "set_property" && command[1] === "pause") this.state.paused = command[2]; if (command[0] === "seek") this.state.time = command[1]; }
  async close() {}
}
test("the paused player moves to the later position of another device and does not start", async () => {
  const shared = await folder(), profile = await folder(), book = join(profile, "talk.mp3");
  await writeFile(book, "fixture");
  let engine;
  const tables = await openLibraryTables(profile), media = await createMediaPlayer(profile, { tables, mediaCache: null, autosave: { interval: 60000, libraryInterval: 600000 }, Player: class extends Player { constructor() { super(); engine = this; } } });
  await tables.config.save({ Sync: { Folder: shared, DeviceName: "player" } });
  const exchange = await createLibraryExchange(profile, { tables, media, secrets: memorySecrets(), iterations: 100_000 }), second = await device("second", shared);
  try {
    await media.openPaths([book]);
    engine.state.time = 100;
    await exchange.request({ type: "sync" });
    await exchange.request({ type: "set-password", password, remember: false });
    await exchange.request({ type: "sync" });
    await second.sync();
    await second.exchange.request({ type: "unlock", password, remember: false });
    await second.sync();
    const progress = second.library.snapshot().records.find(record => record.kind === "progress");
    expect(progress.value.position).toBe(100);
    await Bun.sleep(1100);
    await second.library.put("progress", { ...progress.value, position: 250 }, progress.id);
    await second.sync();
    // The recording plays here: its position stays, and the changes wait.
    expect(await exchange.request({ type: "sync" })).toMatchObject({ waitingForPause: true });
    expect(engine.state.time).toBe(100);
    await media.command({ type: "pause", value: true });
    const played = await exchange.request({ type: "sync" });
    expect(played).toMatchObject({ waitingForPause: false, problems: [] });
    expect(engine.state).toMatchObject({ time: 250, paused: true });
  } finally { await exchange.close(); await media.close(); await second.stop(); }
});

test("only complete commands are accepted", () => {
  for (const command of [{ type: "sync" }, { type: "settings", device: "home", minutes: 0 }, { type: "unlock", password: "x", remember: true }]) expect(validExchangeCommand(command)).toBe(true);
  for (const command of [null, { type: "other" }, { type: "sync", path: "C:\\" }, { type: "settings", device: "home", minutes: -1 }, { type: "unlock", password: "x" }]) expect(validExchangeCommand(command)).toBe(false);
});
