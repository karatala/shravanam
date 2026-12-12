import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, lstat } from "node:fs/promises";
import { join, resolve, dirname } from "node:path";
import { readWebBuild, readWebUpdate, releaseAssetName } from "@karatala/karatala-ts/web-updater";
import { unpackWebUpdate, updatePath } from "@karatala/karatala-ts/web-updater/zip";
import configuration from "../application-updates.json";

function crc32(bytes: Uint8Array) { let checksum = 0xffffffff; for (const byte of bytes) { checksum ^= byte; for (let bit = 0; bit < 8; bit++) checksum = checksum >>> 1 ^ (checksum & 1 ? 0xedb88320 : 0); } return (checksum ^ 0xffffffff) >>> 0; }
// Stored ZIP entries avoid external compression executables. The shared reader verifies the result.
export function webUpdateZip(files: Map<string, Uint8Array>) {
  const body: Buffer[] = [], directory: Buffer[] = []; let offset = 0;
  for (const [name, value] of files) {
    updatePath(name); const encoded = Buffer.from(name), bytes = Buffer.from(value), checksum = crc32(bytes);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x800, 6); local.writeUInt32LE(checksum, 14); local.writeUInt32LE(bytes.length, 18); local.writeUInt32LE(bytes.length, 22); local.writeUInt16LE(encoded.length, 26);
    body.push(local, encoded, bytes);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x800, 8); central.writeUInt32LE(checksum, 16); central.writeUInt32LE(bytes.length, 20); central.writeUInt32LE(bytes.length, 24); central.writeUInt16LE(encoded.length, 28); central.writeUInt32LE(offset, 42);
    directory.push(central, encoded); offset += local.length + encoded.length + bytes.length;
  }
  const index = Buffer.concat(directory), footer = Buffer.alloc(22); footer.writeUInt32LE(0x06054b50); footer.writeUInt16LE(files.size, 8); footer.writeUInt16LE(files.size, 10); footer.writeUInt32LE(index.length, 12); footer.writeUInt32LE(offset, 16);
  return Buffer.concat([...body, index, footer]);
}
export async function prepareWebUpdate(directory = "dist", output = "release/web-update") {
  const root = resolve(directory), build = readWebBuild(JSON.parse(await readFile(join(root, "app-build.json"), "utf8")));
  if ((await lstat(root)).isSymbolicLink()) throw new Error("Use a local production output directory without links.");
  if (build.appId !== configuration.appId || !build.revision) throw new Error("Build committed tagged sources before preparing an interface update. / Перед подготовкой обновления соберите закоммиченные исходники нужной версии.");
  const names = JSON.parse(await readFile(join(root, "asset-list.json"), "utf8"));
  if (!Array.isArray(names) || names.length > 10000 || !names.includes("index.html") || !names.includes("app-build.json")) throw new Error("The current web asset list is missing or invalid.");
  const files = new Map<string, Uint8Array>(); let total = 0;
  for (const name of names) {
    if (typeof name !== "string") throw new Error("Invalid update asset"); updatePath(name);
    const path = resolve(root, name), metadata = await lstat(path);
    let parent = dirname(path);
    while (parent !== root) { if ((await lstat(parent)).isSymbolicLink()) throw new Error("Linked files cannot enter the update."); parent = dirname(parent); }
    if (!metadata.isFile() || metadata.isSymbolicLink() || name.endsWith(".map")) throw new Error("Only current production web files can enter the update.");
    const bytes = await readFile(path); total += bytes.length;
    if (total > 256 * 1024 * 1024 || files.has(name)) throw new Error("The web update is too large or has duplicate files.");
    files.set(name, bytes);
  }
  const bytes = webUpdateZip(files); unpackWebUpdate(bytes);
  const archiveName = releaseAssetName(configuration.archiveName, build.version), manifestName = releaseAssetName(configuration.manifestName, build.version);
  const manifest = readWebUpdate({ ...build, format: 1, archive: { name: archiveName, size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") } }, archiveName);
  await mkdir(output, { recursive: true });
  await writeFile(join(output, archiveName), bytes); await writeFile(join(output, manifestName), JSON.stringify(manifest, null, 2) + "\n");
  return { archiveName, manifestName, manifest };
}
if (import.meta.main) { const result = await prepareWebUpdate(Bun.argv[2], Bun.argv[3]); console.log(`Prepared ${result.archiveName} and ${result.manifestName}. No release was published.`); }
