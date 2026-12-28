import { afterAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createLibraryExchange } from "../desktop/library-exchange.js";
import { linkSource, openLibraryTables } from "../desktop/library-tables.js";
import { createLibraryStore } from "../desktop/library-store.js";
import { createMediaPlayer } from "../desktop/media.js";
import { encryptChunkedBytes } from "@karatala/karatala-ts/encryption";
import { plainPath, removedMark } from "../src/folder-file.ts";
import { validExchangeCommand } from "../src/library-exchange.ts";
import { openKeyFileForDevice } from "../src/library-key.ts";
import { recordingStateId, trashTargets } from "../src/recording-trash.ts";

const url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ", other = "https://www.youtube.com/watch?v=aBcDeFgHiJk", password = "four words for tests";
const folders = [];
async function folder() { await mkdir(resolve("tmp"), { recursive: true }); const path = await mkdtemp(join(resolve("tmp"), "library-exchange-")); folders.push(path); return path; }
afterAll(async () => { for (const path of folders) await rm(path, { recursive: true, force: true }); });

function memorySecrets() { let saved = null; return { supported: true, load: async () => saved && Uint8Array.from(saved), store: async raw => { saved = Uint8Array.from(raw); }, remove: async () => { saved = null; }, get saved() { return saved; } }; }
/** The library of one device without a player. */
async function device(name, shared, { profile, secrets = memorySecrets() } = {}) {
  profile ??= await folder();
  const tables = await openLibraryTables(profile), library = await createLibraryStore(tables), media = { busy: false, saveLibrary: async () => {}, joinDevices: async action => media.busy ? null : library.exchangeTables(saved => action(saved)), attachCopy: async (mediaId, path) => { await library.bindCopy(linkSource(url).id.replace(/^./, "e"), mediaId, path); } };
  await tables.config.save({ Sync: { Folder: shared, DeviceName: name } });
  const exchange = await createLibraryExchange(profile, { tables, media, secrets, iterations: 100_000 });
  return { profile, tables, library, media, exchange, secrets, sync: () => exchange.request({ type: "sync" }), async stop() { await exchange.close(); tables.close(); } };
}
async function pair() {
  const shared = await folder(), first = await device("first", shared), second = await device("second", shared);
  await first.sync(); await second.sync();
  return { shared, first, second };
}
/** Both devices encrypt their libraries with one password. */
async function encryptedPair() {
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

/** The same as earlier versions: the time of the change and the contents, encrypted with the key of the folder. */
async function encryptOld(shared, id, content, time = 1000) {
  const { dataKey } = await openKeyFileForDevice(new Uint8Array(await readFile(join(shared, "sync", "library.key"))), password), bytes = new Uint8Array(8 + content.length);
  new DataView(bytes.buffer).setFloat64(0, time); bytes.set(content, 8);
  await mkdir(join(shared, id, ".."), { recursive: true });
  await writeFile(join(shared, id), id.startsWith("media/") ? await encryptChunkedBytes(dataKey, content, "media", { chunkSize: 1024 * 1024 }) : await encryptChunkedBytes(dataKey, bytes, id));
}
const head = async path => (await readFile(path)).subarray(0, 6).toString("latin1");

test("without encryption no password is needed, and every file is a usual one without secrets", async () => {
  const shared = await folder(), first = await device("first", shared), book = join(await folder(), "Talk.mp3");
  try {
    await writeFile(book, "fixture");
    await first.library.bindLocal({ key: "a".repeat(64), name: "Talk.mp3", kind: "audio", path: book, file: { name: "Talk.mp3", size: 7, lastModified: 1000 } });
    const online = await first.library.bindSource({ key: linkSource(url).id, url, title: "Lecture" });
    await first.library.put("image", { targetId: online.mediaId, role: "cover", dataUrl: pixel("a") });
    await first.library.put("text", { targetId: online.mediaId, role: "subtitle", language: "en", original: "1\n00:00:01,000 --> 00:00:02,000\nSome words\n", edited: null, cues: [{ start: 1, end: 2, text: "Some words" }] });
    expect(await first.sync()).toMatchObject({ status: "open", encrypt: false, key: "new", locked: { devices: [], files: 0 }, problems: [] });
    expect((await readdir(join(shared, "sync"))).sort()).toEqual(["first.db", "first.ini"]);
    const snapshot = await readFile(join(shared, "sync", "first.db")), [cover] = await readdir(join(shared, "covers")), [words] = await readdir(join(shared, "subs"));
    expect(snapshot.subarray(0, 16).toString("latin1")).toBe("SQLite format 3\0");
    // One file is enough to read it: it does not need a write-ahead log.
    expect([...snapshot.subarray(18, 20)]).toEqual([1, 1]);
    expect(await readFile(join(shared, "covers", cover))).toEqual(Buffer.from(pixel("a").split(",")[1], "base64"));
    expect(await readFile(join(shared, "subs", words), "utf8")).toContain("Some words");
    // The place of a file on this device stays here.
    for (const bytes of [snapshot, await readFile(join(shared, "sync", "first.ini"))]) for (const secret of [book, book.replaceAll("\\", "/"), first.profile, "library-exchange-"]) expect(bytes.includes(secret)).toBe(false);
  } finally { await first.stop(); }
});

test("plain and encrypted devices share one folder, and the password is asked only for the encrypted library", async () => {
  const { shared, first, second } = await pair();
  try {
    await first.library.bindSource({ key: linkSource(url).id, url, title: "Lecture" });
    await second.library.bindSource({ key: linkSource(other).id, url: other, title: "Second lecture" });
    await first.exchange.request({ type: "set-password", password, remember: false });
    expect(await first.sync()).toMatchObject({ encrypt: true, key: "open" });
    expect(await head(join(shared, "sync", "first.db"))).toStartWith("KTKS");
    // The second device still sends its library and says whose library it cannot read.
    expect(await second.sync()).toMatchObject({ status: "open", encrypt: false, key: "locked", locked: { devices: ["first"], files: 0 }, problems: [] });
    expect(await head(join(shared, "sync", "second.db"))).toBe("SQLite");
    expect(await first.sync()).toMatchObject({ locked: { devices: [] }, problems: [] });
    expect(values(first.library, "media")).toHaveLength(2);
    await second.exchange.request({ type: "unlock", password, remember: false });
    expect(await second.sync()).toMatchObject({ encrypt: false, key: "open", locked: { devices: [], files: 0 }, problems: [] });
    expect(values(second.library, "media")).toHaveLength(2);
    expect(await head(join(shared, "sync", "second.db"))).toBe("SQLite");
    expect(await head(join(shared, "sync", "first.db"))).toStartWith("KTKS");
  } finally { await first.stop(); await second.stop(); }
});

test("encryption is turned on and off, and only the library of this device changes", async () => {
  const { shared, first, second } = await pair(), path = join(shared, "sync", "first.db");
  try {
    const online = await first.library.bindSource({ key: linkSource(url).id, url, title: "Lecture" });
    await first.library.put("image", { targetId: online.mediaId, role: "cover", dataUrl: pixel("a") });
    await first.sync();
    const [cover] = await readdir(join(shared, "covers"));
    await expect(first.exchange.request({ type: "encrypt", value: true })).rejects.toThrow("Type the folder password first");
    expect(first.tables.config.read().Sync.Encrypt).toBe(false);
    await first.exchange.request({ type: "set-password", password, remember: false });
    await first.sync();
    expect(await head(path)).toStartWith("KTKS");
    expect(await head(join(shared, "covers", cover))).toContain("PNG");
    expect(await head(join(shared, "sync", "second.db"))).toBe("SQLite");
    await first.exchange.request({ type: "encrypt", value: false });
    expect(await first.sync()).toMatchObject({ encrypt: false, problems: [] });
    expect(await head(path)).toBe("SQLite");
    await first.exchange.request({ type: "encrypt", value: true });
    await first.sync();
    expect(await head(path)).toStartWith("KTKS");
    await first.stop();
    // Without the password an encrypted device sends nothing plain. The person can still turn encryption off.
    const again = await device("first", shared, { profile: first.profile });
    try {
      await again.library.bindSource({ key: linkSource(other).id, url: other, title: "Second lecture" });
      const before = await readFile(path);
      expect(await again.sync()).toMatchObject({ encrypt: true, key: "locked", problems: [] });
      expect(await readFile(path)).toEqual(before);
      await again.exchange.request({ type: "encrypt", value: false });
      await again.sync();
      expect(await head(path)).toBe("SQLite");
      expect(await second.sync()).toMatchObject({ problems: [], locked: { devices: [] } });
      expect(values(second.library, "media")).toHaveLength(2);
    } finally { await again.stop(); }
  } finally { await second.stop(); }
});

test("encrypted files of an earlier version become usual files only with the password", async () => {
  const { shared, first, second } = await encryptedPair(), content = new Uint8Array(2_500_000).map((_value, idx) => idx * 7 % 251), book = join(await folder(), "Talk.mp3");
  await writeFile(book, content);
  await first.library.bindLocal({ key: "a".repeat(64), name: "Talk.mp3", kind: "audio", path: book, file: { name: "Talk.mp3", size: content.length, lastModified: 1000 } });
  const online = await first.library.bindSource({ key: linkSource(url).id, url, title: "Lecture" });
  await first.library.put("image", { targetId: online.mediaId, role: "cover", dataUrl: pixel("a") });
  await first.library.put("text", { targetId: online.mediaId, role: "subtitle", language: "en", original: "1\n00:00:01,000 --> 00:00:02,000\nSome words\n", edited: null, cues: [{ start: 1, end: 2, text: "Some words" }] });
  await first.sync(); await second.sync();
  await first.stop(); await second.stop();
  const cover = `covers/${(await readdir(join(shared, "covers")))[0]}`, words = `subs/${(await readdir(join(shared, "subs")))[0]}`, audio = `media/file-talk-${content.length}.mp3`;
  const plain = { [cover]: await readFile(join(shared, cover)), [words]: await readFile(join(shared, words)), [audio]: Buffer.from(content) };
  for (const [id, bytes] of Object.entries(plain)) await encryptOld(shared, id, bytes);
  // The state of an earlier version has the key beside the folder.
  const statePath = join(first.profile, "state", "sync.json"), keyId = JSON.parse(await readFile(statePath, "utf8")).key;
  const state = JSON.parse(await readFile(statePath, "utf8")); delete state.key; delete state.plain;
  await writeFile(statePath, JSON.stringify({ ...state, place: `${state.place}\0${keyId}` }));
  const encrypted = await readFile(join(shared, cover));

  const locked = await device("first", shared, { profile: first.profile });
  try {
    await locked.tables.config.save({ Sync: { Encrypt: false } });
    expect(await locked.sync()).toMatchObject({ encrypt: true, key: "locked", locked: { devices: ["second"], files: 3 }, problems: [], media: { copies: [{ locked: true }] } });
    expect(await readFile(join(shared, cover))).toEqual(encrypted);
    await locked.exchange.request({ type: "unlock", password, remember: false });
    expect(await locked.sync()).toMatchObject({ locked: { files: 0 }, problems: [] });
    expect(await copied(locked)).toMatchObject({ problem: "", copies: [{ locked: false, here: true, size: content.length }] });
    for (const [id, bytes] of Object.entries(plain)) expect(Buffer.compare(await readFile(join(shared, id)), bytes)).toBe(0);
    for (const place of ["covers", "subs", "media"]) expect(await readdir(join(shared, place))).toHaveLength(1);
    // The library was encrypted, so it stays encrypted until the person changes this.
    expect(await head(join(shared, "sync", "first.db"))).toStartWith("KTKS");
    // A damaged encrypted copy stays as it is. An interrupted replacement ends with one complete file.
    await encryptOld(shared, audio, content);
    const damaged = (await readFile(join(shared, audio))).subarray(0, 2_000_000);
    await writeFile(join(shared, audio), damaged);
    await rename(join(shared, cover), plainPath(join(shared, cover)));
    expect(await locked.sync()).toMatchObject({ problems: [] });
    expect((await copied(locked)).problem).toContain("The copy stays as it is");
    expect(Buffer.compare(await readFile(join(shared, audio)), damaged)).toBe(0);
    expect(Buffer.compare(await readFile(join(shared, cover)), plain[cover])).toBe(0);
  } finally { await locked.stop(); }
});

test("a removed cover leaves a readable mark, and an empty file is not a removal", async () => {
  const { shared, first, second } = await pair();
  try {
    const online = await first.library.bindSource({ key: linkSource(url).id, url, title: "Lecture" });
    await first.library.put("image", { targetId: online.mediaId, role: "cover", dataUrl: pixel("a") });
    await first.sync(); await second.sync();
    const [name] = await readdir(join(shared, "covers"));
    await writeFile(join(shared, "covers", name), "");
    expect((await second.sync()).problems.join()).toContain(name);
    expect(cover(second.library).value.dataUrl).toBe(pixel("a"));
    await first.sync(); await first.sync();
    await rm(join(first.profile, "covers", name));
    await first.sync();
    expect(await readFile(join(shared, "covers", name))).toEqual(Buffer.from(removedMark));
    await second.sync();
    expect(cover(second.library)).toBeUndefined();
  } finally { await first.stop(); await second.stop(); }
});

test("an encrypted library shows only its file name, and the password is in no file", async () => {
  const shared = await folder(), first = await device("first", shared);
  try {
    const online = await first.library.bindSource({ key: linkSource(url).id, url, title: "Private lecture" });
    await first.library.put("image", { targetId: online.mediaId, role: "cover", dataUrl: pixel("a") });
    await first.library.put("text", { targetId: online.mediaId, role: "subtitle", language: "en", original: "1\n00:00:01,000 --> 00:00:02,000\nPrivate words\n", edited: null, cues: [{ start: 1, end: 2, text: "Private words" }] });
    const reply = await first.exchange.request({ type: "set-password", password, remember: false });
    expect(reply.recoveryKey).toMatch(/^[0-9A-Z]{5}(-[0-9A-Z]{5}){10}$/);
    expect(await first.sync()).toMatchObject({ status: "open", problems: [] });
    expect((await readdir(join(shared, "sync"))).sort()).toEqual(["first.db", "first.ini", "library.key"]);
    const names = (await readdir(shared, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name));
    expect(names).toHaveLength(5);
    for (const name of names) expect((await readFile(name)).includes(password)).toBe(false);
    for (const word of ["Private", "SQLite"]) expect((await readFile(join(shared, "sync", "first.db"))).includes(word)).toBe(false);
    // The settings have the speed and seek steps with the time of their change, and no path of this device.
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

test("subtitles changed on both devices: the later file wins and the other one stays as another version; a change of one side makes no version", async () => {
  const { first, second } = await pair();
  const srt = word => `1\n00:00:01,000 --> 00:00:02,000\n${word}\n`;
  const track = library => library.snapshot().records.find(record => record.kind === "text" && record.value.role === "subtitle");
  /** @param {any} device @param {string} word */
  const edit = async (device, word) => { const record = track(device.library); await device.library.put("text", { ...record.value, versions: undefined, edited: srt(word), cues: [{ start: 1, end: 2, text: word }] }, record.id); await Bun.sleep(20); };
  try {
    const online = await first.library.bindSource({ key: linkSource(url).id, url, title: "Lecture" });
    await first.library.put("text", { targetId: online.mediaId, role: "subtitle", language: "en", original: srt("Hello"), edited: null, cues: [{ start: 1, end: 2, text: "Hello" }] });
    await first.sync(); await second.sync(); await first.sync();
    // Only the second device changes the track: no version.
    await edit(second, "Second only");
    await second.sync(); await first.sync(); await second.sync();
    expect(track(first.library).value.edited).toBe(srt("Second only"));
    for (const { library } of [first, second]) expect(track(library).value.versions).toBeUndefined();
    // Both change it; the first device writes later and its file wins. The second device sends first, so the first device keeps the file of the second one.
    await edit(second, "Second edit");
    await edit(first, "First edit");
    await second.sync(); await first.sync(); await second.sync();
    for (const { library } of [first, second]) expect(track(library).value.edited).toBe(srt("First edit"));
    expect(track(first.library).value.versions?.map(version => version.text)).toEqual([srt("Second edit")]);
    // Both change it again; the second device writes later and sends after the first one, so it keeps the file of the first device that it replaces in the folder.
    await edit(first, "First again");
    await edit(second, "Second again");
    await first.sync(); await second.sync(); await first.sync();
    for (const { library } of [first, second]) expect(track(library).value.edited).toBe(srt("Second again"));
    expect(track(second.library).value.versions?.map(version => version.text)).toEqual([srt("First again")]);
    expect(track(first.library).value.versions?.map(version => version.text)).toEqual([srt("Second edit")]);
    // Taking a version back makes it the text, and it leaves the versions.
    const record = track(first.library);
    await first.library.put("text", { ...record.value, versions: undefined, edited: srt("Second edit"), cues: [{ start: 1, end: 2, text: "Second edit" }] }, record.id);
    expect(track(first.library).value.versions).toBeUndefined();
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
  const { shared, first, second } = await encryptedPair();
  await first.library.bindSource({ key: linkSource(url).id, url, title: "Lecture" });
  await first.sync();
  await first.stop(); await second.stop();
  await rm(join(shared, "sync", "second.db"));
  const fresh = await device("first", shared);
  try {
    const before = await readFile(join(shared, "sync", "first.db"));
    expect(await fresh.sync()).toMatchObject({ encrypt: true, key: "locked", locked: { devices: ["first"] } });
    // The unknown library is not replaced, also when the person turns encryption off.
    await fresh.exchange.request({ type: "encrypt", value: false });
    await fresh.sync();
    expect(await readFile(join(shared, "sync", "first.db"))).toEqual(before);
    await expect(fresh.exchange.request({ type: "unlock", password: "wrong", remember: true })).rejects.toThrow("The password is wrong");
    await fresh.exchange.request({ type: "unlock", password, remember: true });
    expect(await fresh.sync()).toMatchObject({ status: "open", problems: [] });
    expect(values(fresh.library, "media")).toMatchObject([{ title: "Lecture" }]);
  } finally { await fresh.stop(); }
});

test("a password change and a reset with the recovery key keep the other devices connected", async () => {
  const { shared, first, second, recoveryKey } = await encryptedPair();
  try {
    await first.exchange.request({ type: "change-password", current: password, next: "second password" });
    expect(await second.sync()).toMatchObject({ key: "open", problems: [] });
    await expect(second.exchange.request({ type: "change-password", current: password, next: "x" })).rejects.toThrow("The password is wrong");
    await second.exchange.request({ type: "reset-password", recoveryKey, password: "third password" });
    const third = await device("third", shared);
    try { await third.exchange.request({ type: "unlock", password: "third password", remember: false }); expect(await third.sync()).toMatchObject({ key: "open", remembered: false }); }
    finally { await third.stop(); }
    // The remembered key opens the folder after a restart. A device that does not remember it asks for the password.
    await second.stop();
    const again = await device("second", shared, second);
    try {
      expect(await again.sync()).toMatchObject({ key: "open", remembered: true });
      await again.exchange.request({ type: "remember", value: false, password: "" });
      expect(again.secrets.saved).toBeNull();
    } finally { await again.stop(); }
  } finally { await first.stop(); }
});

test("a missing key file comes back from a device that has it, and a new device waits for it", async () => {
  const { shared, first, second } = await encryptedPair(), path = join(shared, "sync", "library.key"), key = await readFile(path);
  try {
    await rename(path, `${path}.moved`);
    const third = await device("third", shared);
    try { expect(await third.sync()).toMatchObject({ key: "waiting" }); await expect(third.exchange.request({ type: "set-password", password, remember: false })).rejects.toThrow("not available now"); }
    finally { await third.stop(); }
    expect(await first.sync()).toMatchObject({ key: "open" });
    expect(Buffer.compare(await readFile(path), key)).toBe(0);
    await writeFile(path, "damaged");
    expect(await second.sync()).toMatchObject({ key: "key-damaged" });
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
    expect((await readdir(join(shared, "sync"))).sort()).toEqual(["laptop.db", "laptop.ini", "second.db", "second.ini"]);
    await second.library.bindSource({ key: linkSource(other).id, url: other, title: "Second lecture" });
    await second.exchange.request({ type: "settings", device: "laptop", minutes: 60 });
    await second.sync();
    expect((await first.sync()).problems[0]).toContain("also uses the name \"laptop\"");
    expect(values(second.library, "media")).toHaveLength(2);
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
    try { await third.sync(); expect(await speeds(third)).toEqual([1.5, 10, 60]); }
    finally { await third.stop(); }
    expect((await second.sync()).problems.join()).toContain("sync/first.ini");
    expect(await speeds(second)).toEqual([1.5, 10, 60]);
  } finally { await first.stop(); await second.stop(); }
});

async function copied(target) { for (let idx = 0; idx < 200 && target.exchange.state().media.job; idx++) await Bun.sleep(10); await Bun.sleep(20); return target.exchange.state().media; }
test("audio is copied to the folder and is used on another device", async () => {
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
    const complete = await readFile(join(shared, "media", "file-gita_2_13-3000000.mp3"));
    expect(Buffer.compare(complete, content)).toBe(0);

    // A copy that did not arrive completely is not used.
    await writeFile(join(shared, "media", "file-gita_2_13-3000000.mp3"), complete.subarray(0, 2_500_000));
    const { copies: [copy] } = (await second.exchange.request({ type: "media" })).media;
    expect(copy.here).toBe(false);
    await second.exchange.request({ type: "restore-media", name: copy.name });
    expect((await copied(second)).problem).toContain("sync application");
    expect(second.library.resolve(copy.mediaId)?.path).toBeUndefined();
    await writeFile(join(shared, "media", "file-gita_2_13-3000000.mp3"), complete);
    await second.exchange.request({ type: "media" });
    await second.exchange.request({ type: "restore-media", name: copy.name });
    expect(await copied(second)).toMatchObject({ problem: "", copies: [{ here: true }] });
    const path = second.library.resolve(copy.mediaId).path;
    expect(path).toEndWith(join("media", "file-gita_2_13-3000000", "gita_2_13.mp3"));
    expect(Buffer.compare(await readFile(path), content)).toBe(0);
    // The recording is still the same one on both devices.
    await second.sync(); await first.sync();
    for (const { library } of [first, second]) expect(values(library, "media")).toHaveLength(1);

    // The person can remove the copy. The files of both devices stay.
    expect((await first.exchange.request({ type: "remove-media", name: "../sync/first.db" })).media.copies).toHaveLength(1);
    expect((await first.exchange.request({ type: "remove-media", name: copy.name })).media).toMatchObject({ copies: [], available: [{ size: content.length }] });
    expect(await readdir(join(shared, "media"))).toEqual([]);
    expect(await readdir(join(shared, "sync"))).toContain("first.db");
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
  for (const command of [{ type: "sync" }, { type: "settings", device: "home", minutes: 0 }, { type: "unlock", password: "x", remember: true }, { type: "media-mode", auto: true }, { type: "encrypt", value: true }, { type: "copy-media", mediaId: "f-1" }, { type: "remove-media", name: "yt-1.mp3" }]) expect(validExchangeCommand(command)).toBe(true);
  for (const command of [null, { type: "other" }, { type: "sync", path: "C:\\" }, { type: "settings", device: "home", minutes: -1 }, { type: "unlock", password: "x" }, { type: "media-mode", auto: 1 }, { type: "encrypt" }, { type: "restore-media" }]) expect(validExchangeCommand(command)).toBe(false);
});
