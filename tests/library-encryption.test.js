import { afterAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createKeyEnvelope, encryptChunkedBytes, openWithPasswordForDevice } from "@karatala/karatala-ts/encryption";
import { createBrowserHost } from "../desktop/browser-host.js";
import { createLibraryEncryption } from "../desktop/library-encryption.js";
import { libraryFileNames } from "../desktop/library-files.js";
import { makeKeyCheck } from "../src/library-key.ts";
import { lockProfile, openLibrary } from "../desktop/library-open.js";
import { createLibraryStore } from "../desktop/library-store.js";
import { oldLibrary } from "./old-library.ts";
import { unsupportedDeviceSecrets } from "../src/device-secret.ts";
import { validLibraryEncryptionRequest } from "../src/library-encryption.ts";

const root = join(tmpdir(), "Shravanam", "tests", `library-encryption-${process.pid}`);
afterAll(() => rm(root, { recursive: true, force: true }));
async function folder() { await mkdir(root, { recursive: true }); return mkdtemp(join(root, "profile-")); }
/** A profile that the earlier version encrypted. */
async function encryptedProfile(password, title) {
  const directory = await folder(), store = oldLibrary();
  store.bindLocal({ key: "file-a", name: `${title}.mp3`, file: { name: `${title}.mp3`, size: 512, lastModified: 1000 } });
  await store.save(directory);
  await writeFile(join(directory, "backup.json"), JSON.stringify({ title }));
  const { envelope, dataKey, recoveryKey } = await createKeyEnvelope(password, { iterations: 100_000 });
  for (const name of await readdir(directory)) if (libraryFileNames.includes(name)) await writeFile(join(directory, name), await encryptChunkedBytes(dataKey, new Uint8Array(await readFile(join(directory, name))), name));
  await writeFile(join(directory, "library.key"), envelope);
  return { directory, envelope, dataKey, recoveryKey };
}
async function contents(directory) { const files = {}; for (const name of (await readdir(directory)).sort()) if ((await stat(join(directory, name))).isFile()) files[name] = (await readFile(join(directory, name))).toString("base64"); return files; }
const titles = async (profile, tables) => (await createLibraryStore(tables)).snapshot().records.filter(record => record.kind === "media").map(record => record.value.title).sort();
const plain = () => unsupportedDeviceSecrets;

test("a plain or a new library asks for nothing", async () => {
  const directory = await folder(), encryption = await createLibraryEncryption(directory, { secretsOf: plain });
  expect(encryption.state()).toMatchObject({ status: "open" });
  expect((await encryption.whenOpen()).size).toBe(0);
  expect(await readdir(directory)).toEqual([]);
});

test("each encrypted old profile asks for its password one time, and the old files stay unchanged", async () => {
  const first = await encryptedProfile("one", "Packaged"), second = await encryptedProfile("two", "Development"), target = first.directory, sources = [first.directory, second.directory];
  const before = [await contents(first.directory), await contents(second.directory)], encryption = await createLibraryEncryption(target, { sources, secretsOf: plain });
  expect(encryption.state()).toEqual({ status: "locked", damagedFile: null, folder: first.directory });
  // Without the key the move stops and writes nothing.
  await expect(openLibrary(target, { sources })).rejects.toMatchObject({ code: "locked" });
  expect(await contents(target)).toEqual(before[0]);
  await expect(encryption.request({ type: "unlock", password: "two" })).rejects.toThrow("The password is wrong");
  expect(await encryption.request({ type: "unlock", password: "one" })).toMatchObject({ status: "locked", folder: second.directory });
  await expect(encryption.request({ type: "recover", recoveryKey: "ABCDE" })).rejects.toThrow("typing mistake");
  await expect(encryption.request({ type: "recover", recoveryKey: first.recoveryKey })).rejects.toThrow("does not open the library");
  expect(await encryption.request({ type: "recover", recoveryKey: second.recoveryKey })).toMatchObject({ status: "open" });
  const tables = await openLibrary(target, { sources, opened: await encryption.whenOpen() });
  try { expect(await titles(target, tables)).toEqual(["Development.mp3", "Packaged.mp3"]); } finally { tables.close(); }
  expect(JSON.parse(await readFile(join(target, "state", "backup.json"), "utf8")).title).toBeString();
  expect(await contents(second.directory)).toEqual(before[1]);
  for (const [name, text] of Object.entries(before[0])) expect((await readFile(join(target, name))).toString("base64")).toBe(text);
  // The next start has the new library and asks for nothing.
  expect((await createLibraryEncryption(target, { sources, secretsOf: plain })).state().status).toBe("open");
});

test("a key that the earlier version remembered opens the library without a question", async () => {
  const { directory, envelope } = await encryptedProfile("pw", "Book"), { raw, dataKey } = await openWithPasswordForDevice(envelope, "pw");
  await writeFile(join(directory, "encryption.json"), JSON.stringify({ remember: true, check: await makeKeyCheck(envelope, dataKey) }));
  const secrets = value => () => ({ ...unsupportedDeviceSecrets, supported: true, load: async () => Uint8Array.from(value) });
  expect((await createLibraryEncryption(directory, { secretsOf: secrets(raw) })).state().status).toBe("open");
  expect((await createLibraryEncryption(directory, { secretsOf: secrets(new Uint8Array(32)) })).state().status).toBe("locked");
});

test("a damaged file, a damaged key file and a missing key file are named, and nothing is replaced", async () => {
  const { directory, envelope } = await encryptedProfile("pw", "Book"), path = join(directory, "library.json"), complete = await readFile(path), damaged = Buffer.from(complete);
  damaged[damaged.length >> 1] ^= 1;
  await writeFile(path, damaged);
  const encryption = await createLibraryEncryption(directory, { secretsOf: plain });
  expect(await encryption.request({ type: "unlock", password: "pw" })).toMatchObject({ status: "data-damaged", damagedFile: "library.json" });
  expect(Buffer.compare(await readFile(path), damaged)).toBe(0);
  await writeFile(path, complete);
  expect(await encryption.request({ type: "unlock", password: "pw" })).toMatchObject({ status: "open" });
  await writeFile(join(directory, "library.key"), envelope.subarray(0, 100));
  expect((await createLibraryEncryption(directory, { secretsOf: plain })).state().status).toBe("key-damaged");
  await rm(join(directory, "library.key"));
  expect((await createLibraryEncryption(directory, { secretsOf: plain })).state()).toMatchObject({ status: "key-missing", folder: directory });
});

test("only complete requests are accepted", () => {
  for (const request of [{ type: "state" }, { type: "unlock", password: "x" }, { type: "recover", recoveryKey: "x" }]) expect(validLibraryEncryptionRequest(request)).toBe(true);
  for (const request of [null, { type: "enable", password: "x" }, { type: "unlock" }, { type: "unlock", password: "x", extra: 1 }, { type: "unlock", password: "x".repeat(1025) }]) expect(validLibraryEncryptionRequest(request)).toBe(false);
});

const origin = "http://127.0.0.1:3000";
const call = (host, body) => host.handle(new Request(`${origin}/__player`, { method: "POST", headers: { Host: "127.0.0.1:3000", Origin: origin, Authorization: `Bearer ${host.token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) }));
test("the local host starts the player only after the password and then has the exchange folder", async () => {
  const { directory } = await encryptedProfile("pw", "Secret book"), options = { profile: directory, secrets: unsupportedDeviceSecrets };
  const closed = createBrowserHost(origin, options);
  expect(await (await call(closed, { method: "encryption", request: { type: "state" } })).json()).toMatchObject({ status: "locked" });
  await closed.close();
  const host = createBrowserHost(origin, options);
  try {
    let answered = false;
    const library = call(host, { method: "library", request: { type: "state" } }).then(response => { answered = true; return response; });
    expect((await (await call(host, { method: "encryption", request: { type: "unlock", password: "bad" } })).json()).error).toContain("The password is wrong");
    await Bun.sleep(50);
    expect(answered).toBe(false);
    expect(await (await call(host, { method: "encryption", request: { type: "unlock", password: "pw" } })).json()).toMatchObject({ status: "open" });
    const state = await (await library).json();
    expect(state.library.records.some(record => record.kind === "media" && record.value.title === "Secret book.mp3")).toBe(true);
    expect(await (await call(host, { method: "folder", request: { type: "state" } })).json()).toMatchObject({ supported: true, configured: false });
    expect(await (await call(host, { method: "folder", request: { type: "exchange", command: { type: "state" } } })).json()).toMatchObject({ status: "off", problems: [] });
  } finally { await host.close(); }
});

test("a second application gets the reason that the page can show", async () => {
  const directory = await folder(), unlock = lockProfile(directory), host = createBrowserHost(origin, { profile: directory, secrets: unsupportedDeviceSecrets });
  try {
    const response = await call(host, { method: "encryption", request: { type: "state" } });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ code: "profile-in-use", error: expect.stringContaining("Another Shravanam already uses this library") });
  } finally { await host.close(); unlock(); }
});

test("a library that cannot be opened is named as the reason, not the connection with the player", async () => {
  const directory = await folder();
  await writeFile(join(directory, "library.json"), "{");
  const host = createBrowserHost(origin, { profile: directory, secrets: unsupportedDeviceSecrets });
  try {
    const state = await call(host, { method: "state" });
    expect([state.status, await state.json()]).toEqual([500, { error: "library" }]);
    expect((await (await call(host, { method: "folder", request: { type: "not-moved" } })).json()).error).toContain("Cannot read the library of the earlier version");
  } finally { await host.close(); }
});
