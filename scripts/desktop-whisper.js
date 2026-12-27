import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

/**
 * Pinned official Windows build of whisper.cpp (MIT) for local speech recognition. Builds are published only under bNNNN tags;
 * b5907 is the newest one and is one commit before v1.9.6, the version of the Android submodule vendor/whisper.cpp. Update the tag, size and SHA-256 together.
 */
export const whisperRelease = {
  tag: "b5907",
  commit: "5eaee0cc9024eb9e9a99469199920c8b7f5cb9ec",
  base: "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/",
  files: { x64: { name: "whisper-bin-x64.zip", size: 9168428, sha256: "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b" } },
};

/** whisper-cli and the libraries that it loads. The archive also has demos, tests and other programs that the package leaves out. */
export const whisperFile = name => name === "whisper-cli.exe" || name === "whisper.dll" || /^ggml[a-z0-9-]*\.dll$/.test(name);

/** The one MIT text of whisper.cpp in this repository (also used by Android). */
export const whisperLicense = "native/android/player/src/main/assets/licenses/whisper.cpp.txt";

export function whisperNotice(file) {
  return [
    "whisper.cpp speech recognition, bundled with Shravanam for local transcription.",
    "",
    "License: MIT; LICENSE.txt in this folder has the full text.",
    `Build: ${file.name} from ${whisperRelease.base}${file.name} (SHA-256 ${file.sha256}).`,
    `Source: https://github.com/ggml-org/whisper.cpp/tree/${whisperRelease.commit}`,
    "Models are not bundled. Shravanam downloads one only when the person presses Download.",
    "",
  ].join("\n");
}

async function defaultExtract(archive, directory) {
  // Windows 10 and later include tar, which reads zip files.
  const child = Bun.spawn(["tar", "-xf", archive, "-C", directory], { stdout: "ignore", stderr: "inherit" });
  if (await child.exited !== 0) throw new Error(`Cannot unpack ${archive}. Delete this file and run bun run build:desktop again.`);
}

/** Puts whisper-cli and its libraries in `<output>/whisper`, where desktop/transcription.js looks after the path of the person. The archive is cached in tmp/whisper-download and checked by size and SHA-256 before use. */
export async function bundleWhisper(output, { arch = process.arch, cacheDirectory = resolve("tmp/whisper-download"), fetch = globalThis.fetch, extract = defaultExtract } = {}) {
  const file = whisperRelease.files[arch];
  if (!file) throw new Error(`No bundled whisper.cpp for Windows on "${arch}". Supported processors: ${Object.keys(whisperRelease.files).join(", ")}. Transcription can still use a whisper-cli path that you enter in Settings.`);
  const archive = join(cacheDirectory, file.name);
  const digest = bytes => createHash("sha256").update(bytes).digest("hex");
  let bytes = existsSync(archive) ? await readFile(archive) : null;
  if (!bytes || bytes.length !== file.size || digest(bytes) !== file.sha256) {
    const response = await fetch(whisperRelease.base + file.name);
    if (!response.ok) throw new Error(`Cannot download whisper.cpp (HTTP ${response.status}) from ${whisperRelease.base + file.name}. Check the internet connection and run bun run build:desktop again.`);
    bytes = Buffer.from(await response.arrayBuffer());
    const actual = digest(bytes);
    if (bytes.length !== file.size || actual !== file.sha256) throw new Error(`The downloaded whisper.cpp archive does not match the pinned build: expected SHA-256 ${file.sha256}, received ${actual}. Do not use this file; check whisperRelease in scripts/desktop-whisper.js.`);
    await mkdir(cacheDirectory, { recursive: true });
    await writeFile(archive + ".part", bytes);
    await rename(archive + ".part", archive);
  }
  const target = join(output, "whisper");
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  const unpacked = await mkdtemp(join(output, "whisper-unpack-"));
  try {
    await extract(archive, unpacked);
    const folder = existsSync(join(unpacked, "Release")) ? join(unpacked, "Release") : unpacked;
    for (const name of (await readdir(folder)).filter(whisperFile)) await copyFile(join(folder, name), join(target, name));
  } finally { await rm(unpacked, { recursive: true, force: true }); }
  if (!existsSync(join(target, "whisper-cli.exe"))) throw new Error(`The whisper.cpp archive ${file.name} has no whisper-cli.exe. Check whisperRelease in scripts/desktop-whisper.js.`);
  await copyFile(resolve(whisperLicense), join(target, "LICENSE.txt"));
  await writeFile(join(target, "NOTICE.txt"), whisperNotice(file));
  return target;
}
