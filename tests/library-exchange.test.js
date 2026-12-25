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
  const tables = await openLibraryTables(profile), library = await createLibraryStore(profile, undefined, tables), media = { busy: false, saveLibrary: async () => {}, joinDevices: async action => media.busy ? null : library.exchangeTables(saved => action(saved)), attachCopy: async (mediaId, path) => { await library.bindCopy(linkSource(url).id.replace(/^./, "e"), mediaId, path); } };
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
    expect((await readdir(join(shared, "sync"))).sort()).toEqual(["first.db", "first.ini", "library.key"]);
    const names = (await readdir(shared, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name));
    expect(names).toHaveLength(5);
    for (const name of names) { const bytes = await readFile(name); for (const word of ["Private", "SQLite", "PNG", password]) expect(bytes.includes(word)).toBe(false); }
    // Only the settings are readable: the speed and seek steps with the time of their change, and no path of this device.
    expect(await readFile(join(shared, "sync", "first.ini"), "utf8")).toBe("[Shared]\nSpeed=1\nSeekBack=15\nSeekForward=30\n\n[Copy]\nChanged=0\n");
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
    expect((await readdir(join(shared, "sync"))).sort()).toEqual(["laptop.db", "laptop.ini", "library.key", "second.db", "second.ini"]);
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
    // Speed and seek steps of another device come to the open player.
    await second.tables.config.save({ Shared: { Speed: 1.75, SeekBack: 5 } });
    await second.sync();
    await exchange.request({ type: "sync" });
    expect(media.snapshot()).toMatchObject({ speed: 1.75, backward: 5, paused: true });
    await media.saveLibrary();
    expect(tables.config.read().Shared).toEqual({ Speed: 1.75, SeekBack: 5, SeekForward: 30 });
  } finally { await exchange.close(); await media.close(); await second.stop(); }
});

const speeds = async target => { const { Speed, SeekBack, SeekForward } = target.tables.config.read().Shared; return [Speed, SeekBack, SeekForward]; };
test("the later choice of speed and seek steps goes to the other device", async () => {
  const { shared, first, second } = await pair();
  try {
    await first.tables.config.save({ Shared: { Speed: 1.5, SeekBack: 10 }, Player: { Mode: "watch" } });
    await first.sync(); await second.sync();
    expect(await speeds(second)).toEqual([1.5, 10, 30]);
    // Other sections stay on their device.
    expect(second.tables.config.read().Player.Mode).toBe("listen");
    await Bun.sleep(5);
    await second.tables.config.save({ Shared: { Speed: 2 } });
    second.media.busy = true;
    await second.sync();
    await Bun.sleep(5);
    await first.tables.config.save({ Shared: { SeekForward: 60 } });
    await first.sync();
    // The later complete set wins, and it waits while a recording plays.
    expect(await second.sync()).toMatchObject({ waitingForPause: true });
    expect(await speeds(second)).toEqual([2, 10, 30]);
    second.media.busy = false;
    await second.sync(); await first.sync();
    for (const target of [first, second]) expect(await speeds(target)).toEqual([1.5, 10, 60]);
    // A new device with the usual values takes the choice, and a damaged file changes nothing.
    await writeFile(join(shared, "sync", "first.ini"), "[Shared]\nSpeed=3\nSeekBa");
    const third = await device("third", shared);
    try { await third.exchange.request({ type: "unlock", password, remember: false }); await third.sync(); expect(await speeds(third)).toEqual([1.5, 10, 60]); }
    finally { await third.stop(); }
    expect((await second.sync()).problems.join()).toContain("sync/first.ini");
    expect(await speeds(second)).toEqual([1.5, 10, 60]);
  } finally { await first.stop(); await second.stop(); }
});

async function copied(target) { for (let idx = 0; idx < 200 && target.exchange.state().media.job; idx++) await Bun.sleep(10); await Bun.sleep(20); return target.exchange.state().media; }
test("audio is copied to the folder encrypted and is used on another device", async () => {
  const { shared, first, second } = await pair(), content = new Uint8Array(3_000_000).map((_value, idx) => idx * 7 % 251), book = join(await folder(), "Gita 2 13.mp3");
  try {
    await writeFile(book, content);
    await first.library.bindLocal({ key: "a".repeat(64), name: "Gita 2 13.mp3", kind: "audio", path: book, file: { name: "Gita 2 13.mp3", size: content.length, lastModified: 1000 } });
    await first.sync(); await second.sync();
    const { media } = await first.exchange.request({ type: "media" });
    expect(media).toMatchObject({ auto: false, copies: [], available: [{ size: content.length }] });
    await first.exchange.request({ type: "copy-media", mediaId: media.available[0].mediaId });
    expect(await copied(first)).toMatchObject({ problem: "", available: [], copies: [{ here: true }] });
    expect(await readdir(join(shared, "media"))).toEqual(["file-gita_2_13-3000000.mp3"]);
    const encrypted = await readFile(join(shared, "media", "file-gita_2_13-3000000.mp3"));
    expect(encrypted.includes(Buffer.from(content.slice(0, 64)))).toBe(false);

    // A copy that did not arrive completely is not used.
    await writeFile(join(shared, "media", "file-gita_2_13-3000000.mp3"), encrypted.subarray(0, 2_500_000));
    const { copies: [copy] } = (await second.exchange.request({ type: "media" })).media;
    expect(copy.here).toBe(false);
    await second.exchange.request({ type: "restore-media", name: copy.name });
    expect((await copied(second)).problem).toContain("sync application");
    expect(second.library.resolve(copy.mediaId)?.path).toBeUndefined();
    await writeFile(join(shared, "media", "file-gita_2_13-3000000.mp3"), encrypted);
    await second.exchange.request({ type: "restore-media", name: copy.name });
    expect(await copied(second)).toMatchObject({ problem: "", copies: [{ here: true }] });
    const path = second.library.resolve(copy.mediaId).path;
    expect(path).toEndWith(join("media", "file-gita_2_13-3000000", "gita_2_13.mp3"));
    expect(Buffer.compare(await readFile(path), content)).toBe(0);
    // The recording is still the same one on both devices.
    await second.sync(); await first.sync();
    for (const { library } of [first, second]) expect(values(library, "media")).toHaveLength(1);

    // The person can remove the copy. The files of both devices stay.
    expect((await first.exchange.request({ type: "remove-media", name: "../sync/library.key" })).media.copies).toHaveLength(1);
    expect((await first.exchange.request({ type: "remove-media", name: copy.name })).media).toMatchObject({ copies: [], available: [{ size: content.length }] });
    expect(await readdir(join(shared, "media"))).toEqual([]);
    expect(await readdir(join(shared, "sync"))).toContain("library.key");
    await first.exchange.request({ type: "copy-media", mediaId: media.available[0].mediaId });
    await copied(first);
    // Trash keeps the copy. A deletion for ever removes it, but not a file that belongs to no known recording.
    await writeFile(join(shared, "media", "file-unknown-5.mp3"), "later");
    await second.library.put("recording-state", { mediaId: copy.mediaId, trashed: true }, recordingStateId(copy.mediaId));
    await second.sync(); await first.sync();
    expect(await readdir(join(shared, "media"))).toHaveLength(2);
    await second.library.purgeRecordings(trashTargets(second.library.snapshot()), undefined);
    await second.sync(); await first.sync();
    expect(await readdir(join(shared, "media"))).toEqual(["file-unknown-5.mp3"]);
    expect(await readFile(book)).toHaveLength(content.length);
  } finally { await first.stop(); await second.stop(); }
});

test("automatic mode copies each file one time, and a missing file is left out", async () => {
  const { shared, first, second } = await pair(), directory = await folder();
  try {
    for (const [idx, name] of ["one.mp3", "two.m4a", "gone.mp3"].entries()) {
      const path = join(directory, name);
      await writeFile(path, `${name} contents`);
      await first.library.bindLocal({ key: String(idx + 1).repeat(64), name, kind: "audio", path, file: { name, size: name.length + 9, lastModified: 1000 } });
    }
    await rename(join(directory, "gone.mp3"), join(directory, "moved.mp3"));
    await first.exchange.request({ type: "media-mode", auto: true });
    await Bun.sleep(300);
    expect((await readdir(join(shared, "media"))).sort()).toEqual(["file-one-16.mp3", "file-two-16.m4a"]);
    const before = await readFile(join(shared, "media", "file-one-16.mp3"));
    await first.sync(); await Bun.sleep(200);
    expect(Buffer.compare(await readFile(join(shared, "media", "file-one-16.mp3")), before)).toBe(0);
    expect(first.tables.config.read().Sync.CopyMedia).toBe("auto");
  } finally { await first.stop(); await second.stop(); }
});

test("only complete commands are accepted", () => {
  for (const command of [{ type: "sync" }, { type: "settings", device: "home", minutes: 0 }, { type: "unlock", password: "x", remember: true }, { type: "media-mode", auto: true }, { type: "copy-media", mediaId: "f-1" }, { type: "remove-media", name: "yt-1.mp3" }]) expect(validExchangeCommand(command)).toBe(true);
  for (const command of [null, { type: "other" }, { type: "sync", path: "C:\\" }, { type: "settings", device: "home", minutes: -1 }, { type: "unlock", password: "x" }, { type: "media-mode", auto: 1 }, { type: "restore-media" }]) expect(validExchangeCommand(command)).toBe(false);
});
