import { afterAll, expect, test } from "bun:test";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createKeyEnvelope, encryptChunkedBytes } from "@karatala/karatala-ts/encryption";
import { createLibraryFiles } from "../desktop/library-files.js";
import { createLibraryStore } from "../desktop/library-store.js";

const root = join(tmpdir(), "Shravanam", "tests", `library-files-${process.pid}`);
afterAll(() => rm(root, { recursive: true, force: true }));
async function profile() { await mkdir(root, { recursive: true }); return mkdtemp(join(root, "profile-")); }
const newKey = async () => (await createKeyEnvelope("test password", { iterations: 100_000 })).dataKey;

test("an encrypted file opens only with its key and under its name, and is never replaced by a new library", async () => {
  const directory = await profile(), key = await newKey(), path = join(directory, "library.json"), files = createLibraryFiles(directory);
  const saved = await encryptChunkedBytes(key, new TextEncoder().encode("{\"position\":1}"), "library.json");
  await writeFile(path, saved);
  await expect(createLibraryStore(directory)).rejects.toMatchObject({ code: "locked" });
  expect(await files.encryptedNames()).toEqual(["library.json"]);
  await files.setKey(await newKey());
  expect(await files.firstDamaged()).toBe("library.json");
  await files.setKey(key);
  expect(await files.firstDamaged()).toBeNull();
  expect(await files.read("library.json")).toBe("{\"position\":1}");
  await copyFile(path, join(directory, "sleep.json"));
  await expect(files.read("sleep.json")).rejects.toMatchObject({ code: "data-damaged" });
  expect(() => files.read("player.json")).toThrow();
  expect(Buffer.compare(await readFile(path), saved)).toBe(0);
});
