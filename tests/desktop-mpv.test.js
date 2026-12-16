import { expect, test } from "bun:test";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bundleMpv, mpvRelease, removeMpvUpdater } from "../scripts/desktop-mpv.js";

const pinned = mpvRelease.files.x64;

test("the pinned mpv builds use the official release address and full SHA-256 values", () => {
  expect(mpvRelease.base).toBe(`https://github.com/shinchiro/mpv-winbuild-cmake/releases/download/${mpvRelease.tag}/`);
  for (const file of Object.values(mpvRelease.files)) {
    expect(file.name).toContain(mpvRelease.tag);
    expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
  }
});

test("a download that does not match the pinned hash is refused and not saved", async () => {
  const root = await mkdtemp(join(tmpdir(), "shravanam-mpv-"));
  const fetch = async () => new Response(new Uint8Array(pinned.size));
  let extracted = false;
  await expect(bundleMpv(join(root, "out"), { arch: "x64", cacheDirectory: join(root, "cache"), fetch, extract: async () => { extracted = true; } })).rejects.toThrow("does not match the pinned build");
  expect(extracted).toBe(false);
  await expect(readFile(join(root, "cache", pinned.name))).rejects.toThrow();
});

test("an unsupported processor gets a clear error before any download", async () => {
  let requested = false;
  await expect(bundleMpv("unused", { arch: "ia32", fetch: async () => { requested = true; return new Response(""); } })).rejects.toThrow("Supported processors: x64, arm64");
  expect(requested).toBe(false);
});

test("a cached archive with a wrong hash is downloaded again", async () => {
  const root = await mkdtemp(join(tmpdir(), "shravanam-mpv-"));
  await Bun.write(join(root, "cache", pinned.name), "old");
  let requests = 0;
  const fetch = async () => { requests++; return new Response("bad", { status: 503 }); };
  await expect(bundleMpv(join(root, "out"), { arch: "x64", cacheDirectory: join(root, "cache"), fetch })).rejects.toThrow("HTTP 503");
  expect(requests).toBe(1);
});

test("the mpv updater and installer are left out of the package", async () => {
  const root = await mkdtemp(join(tmpdir(), "shravanam-mpv-"));
  await Bun.write(join(root, "mpv.exe"), "exe");
  await Bun.write(join(root, "updater.bat"), "update");
  await Bun.write(join(root, "installer", "mpv-install.bat"), "install");
  await removeMpvUpdater(root);
  expect(await Bun.file(join(root, "mpv.exe")).exists()).toBe(true);
  expect(await Bun.file(join(root, "updater.bat")).exists()).toBe(false);
  expect(await Bun.file(join(root, "installer", "mpv-install.bat")).exists()).toBe(false);
});
