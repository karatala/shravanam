import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

/** Pinned Windows mpv builds. mpv does not publish its own Windows builds; mpv.io links to these shinchiro builds. Update the tag, names and SHA-256 values together. */
export const mpvRelease = {
  tag: "20261210",
  commit: "afd386480c",
  base: "https://github.com/shinchiro/mpv-winbuild-cmake/releases/download/20261210/",
  files: {
    x64: { name: "mpv-x86_64-20261210-git-afd386480c.7z", size: 34578079, sha256: "f91b579ecbbf620c7dcd4de100e5a79589fb5ea224e9d2e95c78c792d5eea63a" },
    arm64: { name: "mpv-aarch64-20261210-git-afd386480c.7z", size: 27814111, sha256: "203edeadd55bc82ccf2ef4cd64ce9030d80d2811eb1b7ca50386e5951db70ddd" },
  },
};

export function mpvNotice(file) {
  return [
    "mpv media player, bundled with Shravanam for playback.",
    "",
    "License: mpv is distributed under GNU GPL version 2 or later. Shravanam distributes this copy under GNU GPL version 3; LICENSE.txt in this folder has the full text.",
    `Build: ${file.name} from ${mpvRelease.base}${file.name} (SHA-256 ${file.sha256}).`,
    `mpv source: https://github.com/mpv-player/mpv/tree/${mpvRelease.commit}`,
    "Build recipe and the source of the bundled libraries: https://github.com/shinchiro/mpv-winbuild-cmake",
    "Project site: https://mpv.io",
    "",
  ].join("\n");
}

async function defaultExtract(archive, directory) {
  const tool = Bun.which("7z") ?? Bun.which("7za") ?? ["C:\\Program Files\\7-Zip\\7z.exe", "C:\\Program Files (x86)\\7-Zip\\7z.exe"].find(path => existsSync(path));
  if (!tool) throw new Error("Cannot unpack the mpv archive because 7-Zip is not installed. Install 7-Zip from https://www.7-zip.org (for example: winget install 7zip.7zip), then run bun run build:desktop again.");
  const child = Bun.spawn([tool, "x", "-y", `-o${directory}`, archive], { stdout: "ignore", stderr: "inherit" });
  if (await child.exited !== 0) throw new Error(`Cannot unpack ${archive}. Delete this file and run bun run build:desktop again.`);
}

/** The shinchiro archive also has its own updater. It would replace the pinned build without the hash check, so the package leaves it out. */
export const mpvUpdaterFiles = ["updater.bat", "installer"];

export async function removeMpvUpdater(directory) {
  for (const name of mpvUpdaterFiles) await rm(join(directory, name), { recursive: true, force: true });
}

/** Puts the pinned mpv build in `<output>/mpv`, where desktop/mpv.js looks first. The archive is cached in tmp/mpv-download and checked by size and SHA-256 before use. */
export async function bundleMpv(output, { arch = process.arch, cacheDirectory = resolve("tmp/mpv-download"), fetch = globalThis.fetch, extract = defaultExtract } = {}) {
  const file = mpvRelease.files[arch];
  if (!file) throw new Error(`No bundled mpv for Windows on "${arch}". Supported processors: ${Object.keys(mpvRelease.files).join(", ")}.`);
  const archive = join(cacheDirectory, file.name);
  const digest = bytes => createHash("sha256").update(bytes).digest("hex");
  let bytes = existsSync(archive) ? await readFile(archive) : null;
  if (!bytes || bytes.length !== file.size || digest(bytes) !== file.sha256) {
    const response = await fetch(mpvRelease.base + file.name);
    if (!response.ok) throw new Error(`Cannot download mpv (HTTP ${response.status}) from ${mpvRelease.base + file.name}. Check the internet connection and run bun run build:desktop again.`);
    bytes = Buffer.from(await response.arrayBuffer());
    const actual = digest(bytes);
    if (bytes.length !== file.size || actual !== file.sha256) throw new Error(`The downloaded mpv archive does not match the pinned build: expected SHA-256 ${file.sha256}, received ${actual}. Do not use this file; check mpvRelease in scripts/desktop-mpv.js.`);
    await mkdir(cacheDirectory, { recursive: true });
    await writeFile(archive + ".part", bytes);
    await rename(archive + ".part", archive);
  }
  const target = join(output, "mpv");
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  await extract(archive, target);
  await removeMpvUpdater(target);
  if (!existsSync(join(target, "mpv.exe"))) throw new Error(`The mpv archive ${file.name} has no mpv.exe at its top level. Check mpvRelease in scripts/desktop-mpv.js.`);
  await copyFile(resolve("LICENSE"), join(target, "LICENSE.txt"));
  await writeFile(join(target, "NOTICE.txt"), mpvNotice(file));
  return target;
}
