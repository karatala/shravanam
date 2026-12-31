import { afterAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { encryptChunkedBytes } from "@karatala/karatala-ts/encryption";
import { createLibraryExchange } from "../desktop/library-exchange.js";
import { linkSource, openLibraryTables } from "../desktop/library-tables.js";
import { createLibraryStore } from "../desktop/library-store.js";
import type { DeviceSecretStore } from "../src/device-secret";
import { decryptedSize } from "../src/folder-file";
import { validExchangeCommand } from "../src/library-exchange";
import { createWebDavConnection, davAddress, davListing, webDavFolder } from "../src/webdav-folder";
import { davServer } from "./webdav-server";

const folderPassword = "four words for tests", link = "https://www.youtube.com/watch?v=dQw4w9WgXcQ", other = "https://www.youtube.com/watch?v=aBcDeFgHiJk";
const folders: string[] = [], servers: ReturnType<typeof davServer>[] = [];
async function folder() { await mkdir(resolve("tmp"), { recursive: true }); const path = await mkdtemp(join(resolve("tmp"), "webdav-folder-")); folders.push(path); return path; }
const start = () => { const server = davServer(); servers.push(server); return server; };
afterAll(async () => { for (const server of servers) await server.stop(); for (const path of folders) await rm(path, { recursive: true, force: true }); });
function memorySecrets(): DeviceSecretStore & { saved: Uint8Array | null } { return { supported: true, saved: null, async load() { return this.saved; }, async store(raw) { this.saved = Uint8Array.from(raw); }, async remove() { this.saved = null; } }; }

/** The library of one device without a player. */
async function device(name: string, server: ReturnType<typeof davServer>, { profile = "", secrets = memorySecrets(), serverSecrets = memorySecrets() } = {}) {
  profile ||= await folder();
  const tables = await openLibraryTables(profile), library: any = await createLibraryStore(tables);
  const media: any = { saveLibrary: async () => {}, joinDevices: async (action: any) => library.exchangeTables((saved: any) => action(saved)), attachCopy: async () => {} };
  await tables.config.save({ Sync: { DeviceName: name } });
  const exchange = await createLibraryExchange(profile, { tables, media, secrets, serverSecrets, fetcher: server.fetch, iterations: 100_000 });
  return { profile, tables, library, exchange, secrets, serverSecrets, sync: () => exchange.request({ type: "sync" }), connect: (changes = {}) => exchange.request({ type: "webdav", url: server.url, user: server.user, password: server.password, remember: true, ...changes }), async stop() { await exchange.close(); tables.close(); } };
}
const titles = (library: any) => library.snapshot().records.filter((record: any) => record.kind === "media").map((record: any) => record.value.title).sort();

test("two devices exchange their libraries through a WebDAV server, encrypted when the person wants this", async () => {
  const server = start(), first = await device("first", server), second = await device("second", server);
  try {
    expect(await first.connect()).toMatchObject({ status: "open", encrypt: false, key: "new", problems: [] });
    await first.sync();
    expect(Buffer.from(server.files.get("/dav/Shravanam/sync/first.db")!.data).subarray(0, 6).toString()).toBe("SQLite");
    await first.exchange.request({ type: "set-password", password: folderPassword, remember: true });
    const online = await first.library.bindSource({ key: linkSource(link)!.id, url: link, title: "Private lecture" });
    await first.library.put("image", { targetId: online.mediaId, role: "cover", dataUrl: `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString("base64")}` });
    expect(await first.sync()).toMatchObject({ status: "open", problems: [] });
    expect(await second.connect()).toMatchObject({ status: "open", encrypt: true, key: "locked" });
    await second.exchange.request({ type: "unlock", password: folderPassword, remember: true });
    await second.library.bindSource({ key: linkSource(other)!.id, url: other, title: "Second lecture" });
    expect(await second.sync()).toMatchObject({ status: "open", problems: [] });
    expect(await first.sync()).toMatchObject({ problems: [] });
    for (const { library } of [first, second]) expect(titles(library)).toEqual(["Private lecture", "Second lecture"]);
    expect(second.library.snapshot().records.some((record: any) => record.kind === "image")).toBe(true);
    expect(server.names()).toEqual([expect.stringMatching(/^covers\//), "sync/first.db", "sync/first.ini", "sync/library.key", "sync/second.db", "sync/second.ini"]);
    for (const [name, { data }] of server.files) { expect(Buffer.from(data).includes(folderPassword)).toBe(false); if (name.endsWith(".db")) for (const word of ["Private", "SQLite"]) expect(Buffer.from(data).includes(word)).toBe(false); if (name.includes("/covers/")) expect(Buffer.from(data).includes("PNG")).toBe(true); }
    // A cover gets its name only when it is complete, and a library does not need this.
    expect(server.requests.filter(({ method, path }) => method === "PUT" && path.includes("/covers/")).every(({ path }) => path.endsWith(".pending"))).toBe(true);
    // Nothing changed, so nothing is written again.
    const before = server.requests.length;
    await first.sync(); await first.sync();
    expect(server.requests.slice(before).filter(({ method }) => ["PUT", "MKCOL", "DELETE", "MOVE"].includes(method))).toEqual([]);
    // The password of the server is in no file of the profile.
    for (const entry of await readdir(first.profile, { recursive: true, withFileTypes: true })) if (entry.isFile() && !entry.name.startsWith("shravanam.db")) expect((await readFile(join(entry.parentPath, entry.name), "latin1")).includes(server.password)).toBe(false);
    expect(Buffer.from(server.files.get("/dav/Shravanam/sync/first.ini")!.data).toString()).not.toContain("dav.test");
  } finally { await first.stop(); await second.stop(); }
}, 20_000);

test("the login is asked again when it is not remembered, is refused or belongs to another address", async () => {
  const server = start(), first = await device("first", server);
  await first.connect({ remember: false });
  expect(first.serverSecrets.saved).toBeNull();
  await first.stop();
  const again = await device("first", server, { profile: first.profile });
  try {
    expect(await again.sync()).toMatchObject({ status: "signed-out", problems: [] });
    expect(again.exchange.webdav()).toEqual({ url: server.url, user: "anna", rememberSupported: true });
    expect(await again.connect()).toMatchObject({ status: "open" });
    server.state.password = "another";
    expect(await again.sync()).toMatchObject({ status: "signed-out" });
    server.state.password = server.password;
    server.state.offline = true;
    expect(await again.sync()).toMatchObject({ status: "unavailable", problems: [] });
    server.state.offline = false;
    expect(await again.sync()).toMatchObject({ status: "open" });
  } finally { await again.stop(); }
  const remembered = createWebDavConnection(again.serverSecrets, server.fetch), before = server.requests.length;
  expect(await remembered.open("https://other.test/dav/", "anna")).toBe("signed-out");
  expect(server.requests.length).toBe(before);
  expect(await remembered.open(server.url, "anna")).toMatchObject({ id: `webdav:${server.url}` });
});

test("a wrong connection says what to change and keeps the earlier folder", async () => {
  const server = start(), first = await device("first", server), shared = await folder();
  try {
    await first.exchange.setFolder(shared);
    await expect(first.connect({ password: "wrong" })).rejects.toThrow("did not accept the user name");
    await expect(first.connect({ url: "http://dav.test/dav/" })).rejects.toThrow("Type the HTTPS address");
    await expect(first.connect({ url: "https://dav.test/missing/parent/" })).rejects.toThrow("cannot be used");
    server.state.offline = true;
    await expect(first.connect()).rejects.toThrow("Cannot connect to the server dav.test");
    server.state.offline = false;
    for (const code of ["DEPTH_ZERO_SELF_SIGNED_CERT", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "CERT_HAS_EXPIRED", "ERR_TLS_CERT_ALTNAME_INVALID"]) await expect(createWebDavConnection(memorySecrets(), () => Promise.reject(Object.assign(new Error("tls"), { code }))).connect({ url: server.url, user: "anna", password: "secret" }, false)).rejects.toThrow("certificate is not trusted");
    expect(first.exchange.folder()).toBe(shared);
    expect(first.exchange.webdav()).toMatchObject({ url: "" });
    await first.connect();
    expect(first.exchange.folder()).toBe("");
    // A folder on the disk replaces the server, and its login is forgotten.
    await first.exchange.setFolder(shared);
    expect(first.exchange.webdav()).toMatchObject({ url: "" });
    expect(first.serverSecrets.saved).toBeNull();
  } finally { await first.stop(); }
});

test("a large file gets its name only when it is complete", async () => {
  const server = start(), place = webDavFolder({ url: server.url, user: server.user, password: server.password }, server.fetch), part = new Uint8Array(1024 * 1024).fill(7);
  await place.check(true);
  const output = await place.create("media/yt-1 & a.m4a", "first", part.length * 3);
  for (let idx = 0; idx < 3; idx++) await output.write(part);
  // The request ends the stream before `finish` when all bytes are sent.
  await Bun.sleep(100);
  expect(server.names()).not.toContain("media/yt-1 & a.m4a");
  await output.finish();
  expect(server.names()).toEqual(["media/yt-1 & a.m4a"]);
  expect(server.requests.find(({ method }) => method === "PUT")!.length).toBe(String(part.length * 3));
  expect((await place.list("media")).get("yt-1 & a.m4a")!.size).toBe(part.length * 3);
  expect((await new Response(await place.stream("media/yt-1 & a.m4a")).arrayBuffer()).byteLength).toBe(part.length * 3);
  const stopped = await place.create("media/yt-2.m4a", "first", part.length * 3);
  await stopped.write(part); await stopped.drop();
  server.state.cut = 10;
  const cut = await place.create("media/yt-3.m4a", "first", part.length);
  await cut.write(part);
  await expect(cut.finish()).rejects.toThrow("not complete");
  server.state.password = "another";
  await expect((async () => { const refused = await place.create("media/yt-4.m4a", "first", part.length * 9); for (let idx = 0; idx < 9; idx++) await refused.write(part); await refused.finish(); })()).rejects.toThrow();
  expect(server.names()).toEqual(["media/yt-1 & a.m4a"]);
  expect(await webDavFolder({ url: server.url, user: server.user, password: "another" }, server.fetch).read("sync/none.db")).toBeNull();
});

test("reads the lists of different servers", () => {
  const list = (body: string, tail = "") => davListing(`<?xml version="1.0"?>${tail}<multistatus xmlns="DAV:">${body}</multistatus>`, "https://dav.test/My%20files/sync/");
  const file = (href: string, properties = "") => `<response><href>${href}</href><propstat><prop><resourcetype></resourcetype>${properties}</prop></propstat></response>`;
  expect([...list(file("http://inside:8080/My%20files/sync/home%2Dpc.db", "<getcontentlength>5</getcontentlength><getlastmodified>Fri, 25 Dec 2026 10:00:00 GMT</getlastmodified>"))]).toEqual([["home-pc.db", { fact: "5:1798192800000", size: 5, time: 1798192800000 }]]);
  expect(list(file("/My%20files/sync/a.db", '<getetag>W/"1"</getetag>')).get("a.db")!.fact).toBe(list(file("/My%20files/sync/a.db", "<getetag>&quot;1&#34;</getetag>")).get("a.db")!.fact);
  expect(list(file("/My%20files/sync/deep/a.db") + file("/else/b.db") + '<response><href>/My%20files/sync/</href><propstat><prop><resourcetype><collection/></resourcetype></prop></propstat></response>').size).toBe(0);
  expect(() => list("", '<!DOCTYPE a [<!ENTITY x "y">]>')).toThrow();
  expect(() => davListing("<html>login</html>", "https://dav.test/")).toThrow();
});

test("the address, the command and the size of a copy are checked", async () => {
  expect(davAddress(" https://dav.test/a ")).toBe("https://dav.test/a/");
  for (const wrong of ["", "dav.test", "http://dav.test/", "https://dav.test/?a=1", "https://dav.test/#a"]) expect(() => davAddress(wrong)).toThrow("for example https://");
  expect(() => davAddress("https://anna:hidden@dav.test/")).toThrow(/^(?!.*hidden)/);
  expect(validExchangeCommand({ type: "webdav", url: "https://dav.test/", user: "anna", password: "", remember: true })).toBe(true);
  expect(validExchangeCommand({ type: "webdav", url: "https://dav.test/", user: "anna", password: "" })).toBe(false);
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]) as CryptoKey, chunk = 1024 * 1024;
  for (const size of [0, 1, chunk, chunk + 1, chunk * 2]) { const bytes = await encryptChunkedBytes(key as any, new Uint8Array(size), "media", { chunkSize: chunk }); expect(decryptedSize(bytes.length, bytes.subarray(0, 9))).toBe(size); }
});
