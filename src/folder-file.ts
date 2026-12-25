import type { FileFact } from "./exchange-device";

/** Files of the library folder. Only `sync/<device>.db` can be encrypted, but earlier versions also encrypted covers, subtitles and copies of recordings. */

/** The contents of a cover or subtitle file whose owner removed it. An empty file is an interrupted copy and never a removal. */
export const removedMark = new TextEncoder().encode("Shravanam: removed\n");
/** Encrypted data starts with KTKS. */
export const encryptedHead = (head: Uint8Array) => head.length >= 4 && head[0] === 0x4b && head[1] === 0x54 && head[2] === 0x4b && head[3] === 0x53;
/** A plain library file has its page size and number of pages in the header, so a copy that did not arrive completely is found before it is read. */
export function completeDatabase(bytes: Uint8Array) {
  if (bytes.length < 100 || new TextDecoder().decode(bytes.subarray(0, 15)) !== "SQLite format 3") return false;
  const header = new DataView(bytes.buffer, bytes.byteOffset), page = header.getUint16(16);
  return (page === 1 ? 65536 : page) * header.getUint32(28) === bytes.length;
}
/** The first bytes of a file. */
export async function readHead(stream: ReadableStream<Uint8Array>, size: number) {
  const reader = stream.getReader(), head = new Uint8Array(size);
  let length = 0;
  try { while (length < size) { const part = await reader.read(); if (part.done) break; const bytes = part.value.subarray(0, size - length); head.set(bytes, length); length += bytes.length; } }
  finally { await reader.cancel().catch(() => {}); }
  return head.subarray(0, length);
}
/** The size of encrypted data without its header and the mark after each part. The header has the size of a part. */
export function decryptedSize(size: number, head: Uint8Array) {
  const part = new DataView(head.buffer, head.byteOffset).getUint32(5), rest = size - 69;
  return rest - 16 * Math.max(1, Math.ceil(rest / (part + 16)));
}

/** Tells which files of the folder are encrypted. A file that did not change is read one time. */
export interface FileKinds { encrypted(id: string, file: FileFact): Promise<boolean>; plain(id: string, file: FileFact): void }

const plainName = ".plain";
/** The checked new version of a file waits under this name until it replaces the encrypted one. */
export const plainPath = (path: string) => path + plainName;
/** After an interrupted replacement: gives the checked version its name, or removes it when the first file is still there. */
export async function finishReplacements(folder: { move(from: string, to: string): Promise<FileFact>; remove(path: string): Promise<void> }, directory: string, files: Map<string, FileFact>) {
  for (const name of [...files.keys()].filter(file => file.endsWith(plainName))) {
    const target = name.slice(0, -plainName.length);
    files.delete(name);
    if (files.has(target)) await folder.remove(`${directory}/${name}`); else files.set(target, await folder.move(`${directory}/${name}`, `${directory}/${target}`));
  }
}
