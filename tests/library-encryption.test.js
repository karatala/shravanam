import { afterAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createKeyEnvelope, decryptBytes, encryptBytes, openWithPassword, readEncryptedKind } from "@karatala/karatala-ts/encryption";
import { createLibraryEncryption } from "../desktop/library-encryption.js";
import { createLibraryFiles, libraryFileNames } from "../desktop/library-files.js";
import { createLibraryStore } from "../desktop/library-store.js";
import { openKeyFileForDevice } from "../desktop/library-key.js";
import { createBrowserHost } from "../desktop/browser-host.js";
import { unsupportedDeviceSecrets } from "../src/device-secret.ts";
import { validLibraryEncryptionRequest } from "../src/library-encryption.ts";

const root = join(tmpdir(), "Shravanam", "tests", `library-encryption-${process.pid}`);
afterAll(() => rm(root, { recursive: true, force: true }));
async function profile() { await mkdir(root, { recursive: true }); return mkdtemp(join(root, "profile-")); }
const iterations = 100_000;
const local = { key: "file-a", name: "Secret book.mp3", kind: "audio", file: { name: "Secret book.mp3", size: 512, lastModified: 1000 } };
const kind = async path => readEncryptedKind(await readFile(path));
const exists = path => readFile(path).then(() => true, () => false);
/** A protected storage in memory. `stored` shows what the application gave it. */
function memorySecrets() {
  const secrets = { supported: true, stored: null, async load() { return secrets.stored && Uint8Array.from(secrets.stored); }, async store(secret) { secrets.stored = Uint8Array.from(secret); }, async remove() { secrets.stored = null; } };
  return secrets;
}
async function start(directory, secrets = unsupportedDeviceSecrets) {
  const files = createLibraryFiles(directory);
  const encryption = await createLibraryEncryption(directory, { files, secrets, iterations });
  let open = false;
  void encryption.whenOpen().then(() => { open = true; });
  await Bun.sleep(0);
  return { files, encryption, isOpen: async () => { await Bun.sleep(0); return open; } };
}
async function plainLibrary(directory) {
  const store = await createLibraryStore(directory);
  await store.bindLocal(local);
  await writeFile(join(directory, "playback.json"), JSON.stringify({ speed: 1, backward: 15, forward: 30, links: [{ url: "https://www.youtube.com/watch?v=jNQXAC9IVRw", name: "Secret book.mp3" }] }));
  return store;
}

test("a new installation gets the offer, an existing library does not and stays plain", async () => {
  const fresh = await profile();
  const first = await start(fresh);
  expect(first.encryption.state()).toMatchObject({ status: "off", offer: true, remember: true, rememberSupported: false });
  expect(await first.isOpen()).toBe(true);
  expect((await first.encryption.request({ type: "decline" })).offer).toBe(false);
  expect((await start(fresh)).encryption.state().offer).toBe(false);

  const existing = await profile();
  await plainLibrary(existing);
  const saved = await readFile(join(existing, "library.json"));
  const second = await start(existing, memorySecrets());
  expect(second.encryption.state()).toMatchObject({ status: "off", offer: false });
  expect(await second.isOpen()).toBe(true);
  expect(Buffer.compare(await readFile(join(existing, "library.json")), saved)).toBe(0);
  expect((await readdir(existing)).sort()).toEqual(["library.json", "playback.json"]);
});

test("turning on writes the key file, encrypts every file and shows the recovery key one time", async () => {
  const directory = await profile(), secrets = memorySecrets();
  await plainLibrary(directory);
  const { encryption, files } = await start(directory, secrets);
  await expect(encryption.request({ type: "enable", password: "", remember: true })).rejects.toThrow("The password is empty");
  expect(await exists(join(directory, "library.key"))).toBe(false);
  const reply = await encryption.request({ type: "enable", password: "one two three", remember: true });
  expect(reply).toMatchObject({ status: "unlocked", offer: false, remember: true, remembered: true, incomplete: false });
  expect(reply.recoveryKey).toMatch(/^([0-9A-Z]{5}-){10}[0-9A-Z]{5}$/);
  expect(encryption.state().recoveryKey).toBeUndefined();
  expect(await kind(join(directory, "library.key"))).toBe("key-envelope");
  for (const name of ["library.json", "playback.json"]) {
    const stored = await readFile(join(directory, name));
    expect(readEncryptedKind(stored)).toBe("chunked");
    expect(stored.includes("Secret book")).toBe(false);
  }
  // Nothing in the profile holds the password, the recovery key or the data key in plain form.
  for (const name of await readdir(directory)) {
    const stored = await readFile(join(directory, name));
    expect(stored.includes("one two three")).toBe(false);
    expect(stored.includes(reply.recoveryKey)).toBe(false);
    expect(stored.includes(Buffer.from(secrets.stored))).toBe(false);
  }
  expect(secrets.stored).toHaveLength(32);
  expect((await createLibraryStore(directory, files)).snapshot().records.some(record => record.kind === "media" && record.value.title === "Secret book.mp3")).toBe(true);
});

test("the next start opens with the remembered key, or asks for the password and refuses a wrong one without any change", async () => {
  const directory = await profile(), secrets = memorySecrets();
  await plainLibrary(directory);
  await (await start(directory, secrets)).encryption.request({ type: "enable", password: "one two three", remember: true });

  const remembered = await start(directory, secrets);
  expect(remembered.encryption.state()).toMatchObject({ status: "unlocked", remembered: true });
  expect(await remembered.isOpen()).toBe(true);

  // A computer without a protected storage asks at each start.
  const before = await Promise.all((await readdir(directory)).sort().map(async name => [name, (await readFile(join(directory, name))).toString("base64")]));
  const asked = await start(directory);
  expect(asked.encryption.state()).toMatchObject({ status: "locked", rememberSupported: false });
  expect(await asked.isOpen()).toBe(false);
  await expect(createLibraryStore(directory, asked.files)).rejects.toMatchObject({ code: "locked" });
  for (let attempt = 0; attempt < 5; attempt++) await expect(asked.encryption.request({ type: "unlock", password: "wrong" })).rejects.toThrow("The password is wrong");
  expect(asked.encryption.state().status).toBe("locked");
  expect(await asked.isOpen()).toBe(false);
  expect(await Promise.all((await readdir(directory)).sort().map(async name => [name, (await readFile(join(directory, name))).toString("base64")]))).toEqual(before);
  expect((await asked.encryption.request({ type: "unlock", password: "one two three" })).status).toBe("unlocked");
  expect(await asked.isOpen()).toBe(true);

  // A remembered key of another key file is not used.
  const other = memorySecrets();
  other.stored = crypto.getRandomValues(new Uint8Array(32));
  const stale = await start(directory, other);
  expect(stale.encryption.state()).toMatchObject({ status: "locked", remembered: false });
  // The password opens it and replaces the remembered key.
  expect(await stale.encryption.request({ type: "unlock", password: "one two three" })).toMatchObject({ status: "unlocked", remembered: true });
  expect((await start(directory, other)).encryption.state().status).toBe("unlocked");
});

test("remember on this device can be turned off and on; turning on needs the password", async () => {
  const directory = await profile(), secrets = memorySecrets();
  const { encryption } = await start(directory, secrets);
  await encryption.request({ type: "enable", password: "pw", remember: false });
  expect(secrets.stored).toBe(null);
  expect((await start(directory, secrets)).encryption.state().status).toBe("locked");
  await expect(encryption.request({ type: "remember", value: true })).rejects.toThrow("Type the library password");
  await expect(encryption.request({ type: "remember", value: true, password: "bad" })).rejects.toThrow("The password is wrong");
  expect(encryption.state().remember).toBe(false);
  expect(await encryption.request({ type: "remember", value: true, password: "pw" })).toMatchObject({ remember: true, remembered: true });
  expect((await start(directory, secrets)).encryption.state().status).toBe("unlocked");
  expect(await encryption.request({ type: "remember", value: false })).toMatchObject({ remember: false, remembered: false });
  expect(secrets.stored).toBe(null);
  expect((await start(directory, secrets)).encryption.state().status).toBe("locked");
});

test("the password can be changed, and the recovery key sets a new password", async () => {
  const directory = await profile(), secrets = memorySecrets();
  await plainLibrary(directory);
  const { encryption } = await start(directory, secrets);
  const { recoveryKey } = await encryption.request({ type: "enable", password: "first", remember: true });
  const library = await readFile(join(directory, "library.json"));
  await expect(encryption.request({ type: "change-password", current: "bad", next: "second" })).rejects.toThrow("The password is wrong");
  await expect(encryption.request({ type: "change-password", current: "first", next: "" })).rejects.toThrow("The password is empty");
  await encryption.request({ type: "change-password", current: "first", next: "second" });
  // The data is not written again, and the remembered key still opens it.
  expect(Buffer.compare(await readFile(join(directory, "library.json")), library)).toBe(0);
  expect((await start(directory, secrets)).encryption.state().status).toBe("unlocked");

  const locked = await start(directory);
  await expect(locked.encryption.request({ type: "unlock", password: "first" })).rejects.toThrow("The password is wrong");
  await expect(locked.encryption.request({ type: "reset-password", recoveryKey: recoveryKey.replace(/.$/, character => character === "A" ? "B" : "A"), password: "third" })).rejects.toThrow("typing mistake");
  const otherKey = (await createKeyEnvelope("x", { iterations })).recoveryKey;
  await expect(locked.encryption.request({ type: "reset-password", recoveryKey: otherKey, password: "third" })).rejects.toThrow("does not open the library");
  expect(locked.encryption.state().status).toBe("locked");
  expect((await locked.encryption.request({ type: "reset-password", recoveryKey: recoveryKey.toLowerCase().replaceAll("-", " "), password: "third" })).status).toBe("unlocked");
  expect(await locked.isOpen()).toBe(true);
  const again = await start(directory);
  await expect(again.encryption.request({ type: "unlock", password: "second" })).rejects.toThrow("The password is wrong");
  expect((await again.encryption.request({ type: "unlock", password: "third" })).status).toBe("unlocked");
});

test("turning off needs the password, writes every file plain and removes the key file and the remembered key", async () => {
  const directory = await profile(), secrets = memorySecrets();
  const store = await plainLibrary(directory);
  const plain = store.snapshot();
  const { encryption } = await start(directory, secrets);
  await encryption.request({ type: "enable", password: "pw", remember: true });
  await expect(encryption.request({ type: "disable", password: "bad" })).rejects.toThrow("The password is wrong");
  expect(await kind(join(directory, "library.json"))).toBe("chunked");
  expect(await encryption.request({ type: "disable", password: "pw" })).toMatchObject({ status: "off", remembered: false });
  expect(await exists(join(directory, "library.key"))).toBe(false);
  expect(secrets.stored).toBe(null);
  for (const name of ["library.json", "playback.json"]) expect(await kind(join(directory, name))).toBe(null);
  expect((await createLibraryStore(directory)).snapshot()).toEqual(plain);
  expect((await start(directory, secrets)).encryption.state()).toMatchObject({ status: "off", offer: false });
});

test("a crash in the middle of turning on or off is finished at the next start", async () => {
  // Turning on stopped after the key file and one file.
  const directory = await profile();
  await plainLibrary(directory);
  await writeFile(join(directory, "sleep.json"), "{\"markers\":[]}");
  const created = await createKeyEnvelope("pw", { iterations });
  await writeFile(join(directory, "library.key"), created.envelope);
  const half = createLibraryFiles(directory);
  await half.setKey(created.dataKey);
  await expect(half.convert(name => { if (name === "progress.json") throw new Error("power loss"); })).rejects.toThrow("power loss");
  expect([await kind(join(directory, "library.json")), await kind(join(directory, "playback.json"))]).toEqual(["chunked", null]);
  const resumed = await start(directory);
  expect(resumed.encryption.state().status).toBe("locked");
  expect((await resumed.encryption.request({ type: "unlock", password: "pw" })).status).toBe("unlocked");
  for (const name of ["library.json", "playback.json", "sleep.json"]) expect(await kind(join(directory, name))).toBe("chunked");
  expect((await createLibraryStore(directory, resumed.files)).snapshot().records.some(record => record.kind === "media")).toBe(true);

  // Turning off stopped after one file: the mark in encryption.json tells the next start to continue.
  const settings = JSON.parse(await readFile(join(directory, "encryption.json"), "utf8").catch(() => "{}"));
  await writeFile(join(directory, "encryption.json"), JSON.stringify({ ...settings, turningOff: true }));
  const partial = createLibraryFiles(directory);
  await partial.setKey(created.dataKey, false);
  await expect(partial.convert(name => { if (name === "progress.json") throw new Error("power loss"); })).rejects.toThrow("power loss");
  expect([await kind(join(directory, "library.json")), await kind(join(directory, "sleep.json"))]).toEqual([null, "chunked"]);
  const finishing = await start(directory);
  expect(finishing.encryption.state().status).toBe("locked");
  expect(await finishing.isOpen()).toBe(false);
  expect((await finishing.encryption.request({ type: "unlock", password: "pw" })).status).toBe("off");
  expect(await finishing.isOpen()).toBe(true);
  for (const name of ["library.json", "playback.json", "sleep.json"]) expect(await kind(join(directory, name))).toBe(null);
  expect(await exists(join(directory, "library.key"))).toBe(false);
  expect((await createLibraryStore(directory)).snapshot().records.some(record => record.kind === "media")).toBe(true);
});

test("a damaged key file, a missing key file and a damaged library give different states and never open or replace the library", async () => {
  const directory = await profile(), secrets = memorySecrets();
  await plainLibrary(directory);
  await (await start(directory, secrets)).encryption.request({ type: "enable", password: "pw", remember: true });
  const key = await readFile(join(directory, "library.key")), library = await readFile(join(directory, "library.json"));

  await writeFile(join(directory, "library.key"), key.subarray(0, 100));
  const cut = await start(directory, secrets);
  expect(cut.encryption.state().status).toBe("key-damaged");
  expect(await cut.isOpen()).toBe(false);
  await expect(cut.encryption.request({ type: "unlock", password: "pw" })).rejects.toThrow("not available now");

  const changedKey = Buffer.from(key);
  changedKey[50] ^= 1;
  await writeFile(join(directory, "library.key"), changedKey);
  const changed = await start(directory);
  await expect(changed.encryption.request({ type: "unlock", password: "pw" })).rejects.toThrow("The password is wrong");

  await rm(join(directory, "library.key"));
  const missing = await start(directory, secrets);
  expect(missing.encryption.state()).toMatchObject({ status: "key-missing", damagedFile: "library.json", offer: false });
  expect(await missing.isOpen()).toBe(false);
  await expect(missing.encryption.request({ type: "enable", password: "new", remember: false })).rejects.toThrow("not available now");
  await expect(createLibraryStore(directory, missing.files)).rejects.toMatchObject({ code: "locked" });

  await writeFile(join(directory, "library.key"), key);
  const damagedLibrary = Buffer.from(library);
  damagedLibrary[damagedLibrary.length - 3] ^= 1;
  await writeFile(join(directory, "library.json"), damagedLibrary);
  // With a remembered key and with the password the state is the same: the file is named and nothing starts.
  expect((await start(directory, secrets)).encryption.state()).toMatchObject({ status: "data-damaged", damagedFile: "library.json" });
  const damaged = await start(directory);
  expect(await damaged.encryption.request({ type: "unlock", password: "pw" })).toMatchObject({ status: "data-damaged", damagedFile: "library.json" });
  expect(await damaged.isOpen()).toBe(false);
  await expect(createLibraryStore(directory, damaged.files)).rejects.toMatchObject({ code: "locked" });
  expect(Buffer.compare(await readFile(join(directory, "library.json")), damagedLibrary)).toBe(0);
  // After the person restores the file from a copy, the same window opens it.
  await writeFile(join(directory, "library.json"), library);
  expect(await damaged.encryption.request({ type: "unlock", password: "pw" })).toMatchObject({ status: "unlocked", damagedFile: null });
  expect(await damaged.isOpen()).toBe(true);
  expect(Buffer.compare(await readFile(join(directory, "library.json")), library)).toBe(0);
});

test("the key for the device storage is the same key that the shared module opens", async () => {
  const created = await createKeyEnvelope("pässword ﬁ", { iterations });
  const { raw, dataKey } = await openKeyFileForDevice(created.envelope, "pässword fi");
  expect(raw).toHaveLength(32);
  const bytes = new TextEncoder().encode("text");
  expect(await decryptBytes(dataKey, await encryptBytes(created.dataKey, bytes, "a"), "a")).toEqual(bytes);
  expect(await decryptBytes(await openWithPassword(created.envelope, "pässword fi"), await encryptBytes(dataKey, bytes, "b"), "b")).toEqual(bytes);
  await expect(openKeyFileForDevice(created.envelope, "other")).rejects.toMatchObject({ code: "wrong-password" });
  await expect(openKeyFileForDevice(created.envelope, "")).rejects.toMatchObject({ code: "empty-password" });
  await expect(openKeyFileForDevice(created.envelope.subarray(1), "x")).rejects.toMatchObject({ code: "key-file-format" });
  const cheap = Uint8Array.from(created.envelope);
  new DataView(cheap.buffer).setUint32(6, 1000);
  await expect(openKeyFileForDevice(cheap, "pässword fi")).rejects.toMatchObject({ code: "key-file-format" });
});

test("encryption requests are checked and limited", () => {
  for (const request of [{ type: "state" }, { type: "decline" }, { type: "enable", password: "a", remember: false }, { type: "unlock", password: "a" }, { type: "disable", password: "a" }, { type: "change-password", current: "a", next: "b" }, { type: "reset-password", recoveryKey: "a", password: "b" }, { type: "remember", value: true }, { type: "remember", value: true, password: "a" }]) expect(validLibraryEncryptionRequest(request)).toBe(true);
  for (const request of [null, [], { type: "other" }, { type: "unlock" }, { type: "unlock", password: 1 }, { type: "unlock", password: "a", extra: 1 }, { type: "enable", password: "a", remember: "yes" }, { type: "unlock", password: "a".repeat(1025) }, { type: "remember", value: true, password: 5 }, { type: "__proto__" }]) expect(validLibraryEncryptionRequest(request)).toBe(false);
});

test("the local host answers encryption requests while the library is locked and starts the player only after the password", async () => {
  const directory = await profile();
  await plainLibrary(directory);
  await (await start(directory)).encryption.request({ type: "enable", password: "pw", remember: false });
  const origin = "http://127.0.0.1:3000";
  const call = (host, body) => host.handle(new Request(`${origin}/__player`, { method: "POST", headers: { Host: "127.0.0.1:3000", Origin: origin, "Content-Type": "application/json", Authorization: `Bearer ${host.token}` }, body: JSON.stringify(body) }));

  // A locked host closes without waiting for a player that never starts.
  const closed = createBrowserHost(origin, { profile: directory, secrets: unsupportedDeviceSecrets });
  expect(await (await call(closed, { method: "encryption", request: { type: "state" } })).json()).toMatchObject({ status: "locked" });
  await closed.close();

  const host = createBrowserHost(origin, { profile: directory, secrets: unsupportedDeviceSecrets });
  try {
    let answered = false;
    const library = call(host, { method: "library", request: { type: "state" } }).then(response => { answered = true; return response; });
    const refused = await call(host, { method: "encryption", request: { type: "unlock", password: "bad" } });
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toContain("The password is wrong");
    expect((await call(host, { method: "encryption", request: { type: "unlock", password: "bad", extra: 1 } })).status).toBe(400);
    await Bun.sleep(50);
    expect(answered).toBe(false);
    expect(await (await call(host, { method: "encryption", request: { type: "unlock", password: "pw" } })).json()).toMatchObject({ status: "unlocked" });
    const state = await (await library).json();
    expect(state.library.records.some(record => record.kind === "media" && record.value.title === "Secret book.mp3")).toBe(true);
    for (const name of await readdir(directory)) if (libraryFileNames.includes(name)) expect(await kind(join(directory, name))).toBe("chunked");
  } finally { await host.close(); }
});

test("a library in shravanam.db gets no offer, and encryption is refused without a change", async () => {
  const directory = await profile();
  await writeFile(join(directory, "shravanam.db"), "");
  const { encryption } = await start(directory);
  expect(encryption.state()).toMatchObject({ status: "off", offer: false });
  await expect(encryption.request({ type: "enable", password: "one two three", remember: false })).rejects.toThrow("shravanam.db has no encryption yet");
  expect(await readdir(directory)).toEqual(["shravanam.db"]);
});
