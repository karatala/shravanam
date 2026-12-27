import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { bundleWhisper, whisperFile, whisperRelease } from "../scripts/desktop-whisper.js";

const pinned = whisperRelease.files.x64;

test("the pinned whisper.cpp build uses the official release address and a full SHA-256 value", () => {
  expect(whisperRelease.base).toBe(`https://github.com/ggml-org/whisper.cpp/releases/download/${whisperRelease.tag}/`);
  expect(pinned.sha256).toMatch(/^[0-9a-f]{64}$/);
});

test("the package keeps whisper-cli and its libraries only", () => {
  expect(["whisper-cli.exe", "whisper.dll", "ggml.dll", "ggml-base.dll", "ggml-cpu-haswell.dll"].every(whisperFile)).toBe(true);
  expect(["main.exe", "whisper-server.exe", "SDL2.dll", "llama.dll", "parakeet.dll", "test-vad.exe"].some(whisperFile)).toBe(false);
});

test("a download that does not match the pinned hash is refused and not saved", async () => {
  const root = await mkdtemp(join(tmpdir(), "shravanam-whisper-"));
  let extracted = false;
  await expect(bundleWhisper(join(root, "out"), { arch: "x64", cacheDirectory: join(root, "cache"), fetch: async () => new Response(new Uint8Array(pinned.size)), extract: async () => { extracted = true; } })).rejects.toThrow("does not match the pinned build");
  expect(extracted).toBe(false);
  await expect(readFile(join(root, "cache", pinned.name))).rejects.toThrow();
});

test("an unsupported processor gets a clear error before any download", async () => {
  let requested = false;
  await expect(bundleWhisper("unused", { arch: "arm64", fetch: async () => { requested = true; return new Response(""); } })).rejects.toThrow("Supported processors: x64");
  expect(requested).toBe(false);
});

// Runs only where a build already downloaded the pinned archive into tmp/whisper-download; it makes no network request.
test.skipIf(process.platform !== "win32" || !existsSync(resolve("tmp/whisper-download", pinned.name)))("the cached pinned archive gives whisper-cli, its libraries, the MIT text and a notice", async () => {
  const root = await mkdtemp(join(tmpdir(), "shravanam-whisper-"));
  const target = await bundleWhisper(root, { arch: "x64", fetch: async () => { throw new Error("no network in this test"); } });
  const names = await readdir(target);
  expect(names).toContain("whisper-cli.exe");
  expect(names).toContain("LICENSE.txt");
  expect(names.filter(name => !["LICENSE.txt", "NOTICE.txt"].includes(name)).every(whisperFile)).toBe(true);
  expect(await readFile(join(target, "LICENSE.txt"), "utf8")).toContain("MIT License");
  expect(await readFile(join(target, "NOTICE.txt"), "utf8")).toContain(pinned.sha256);
  expect(names.some(name => name.startsWith("whisper-unpack-"))).toBe(false);
  expect((await readdir(root)).some(name => name.startsWith("whisper-unpack-"))).toBe(false);
});
