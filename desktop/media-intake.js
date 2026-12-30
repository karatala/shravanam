import { createHash } from "node:crypto";
import { realpath, stat } from "node:fs/promises";
import { basename } from "node:path";
import { sourceFileId, filenameSourceId } from "../src/source-file-id.ts";
import { mediaKind } from "../src/playback.ts";
import { primaryRecords } from "../src/library.ts";
import { recordsOf } from "./library-links.js";
import { youtubeSource } from "./youtube.js";

/** Checks one media file and gives its private identity. @param {string} candidate @returns {Promise<{ id: string, path: string, name: string, title?: string, kind: "audio" | "video", file: import("../src/data/model.ts").FileIdentity }>} */
export async function inspectPath(candidate) {
  const path = await realpath(candidate);
  const metadata = await stat(path);
  if (!metadata.isFile()) throw new Error("Not a file");
  const name = basename(path);
  const kind = mediaKind(name);
  if (!kind) throw new Error("Unsupported file");
  const id = createHash("sha256").update(path).update(`\0${metadata.size}\0${metadata.mtimeMs}`).digest("hex");
  return { id, path, name, kind, file: { name, size: metadata.size, lastModified: Math.trunc(metadata.mtimeMs) } };
}

/**
 * Checks the files that the person opened and connects each one with its recording. A file name with the ID of a source goes to the recording of that source.
 * @param {string[]} incoming
 * @param {{ library: any, sourceIdRules: any[], sourceBindings: any, bindLibrarySource: (source: any, title: string) => Promise<any>, register: (entry: any) => void }} host
 */
export async function acceptPaths(incoming, { library, sourceIdRules, sourceBindings, bindLibrarySource, register }) {
  /** @type {import("../src/playback.ts").PlaybackError | undefined} */
  let failure;
  const entries = [];
  for (const candidate of incoming) {
    if (typeof candidate !== "string" || candidate.includes("\0")) continue;
    const name = basename(candidate);
    const kind = mediaKind(name);
    if (!kind) { failure ??= { code: "format", name }; continue; }
    try {
      const entry = await inspectPath(candidate);
      const identity = filenameSourceId(entry.name);
      const matches = identity ? recordsOf(primaryRecords(library.snapshot()), "source").filter(record => sourceFileId(record.value.url, sourceIdRules) === identity) : [];
      const source = matches.length === 1 ? matches[0] : null;
      const media = source && primaryRecords(library.snapshot()).filter(record => record.kind === "media" && record.value.sourceId === source.id);
      if (media && media.length === 1) {
        await library.bindAlias(entry.id, media[0].id, entry.path);
        if (identity?.startsWith("yt_")) sourceBindings[entry.id] = youtubeSource(source.value.url).id;
      }
      else if (!matches.length && identity && /^yt_[\w-]{11}$/.test(identity)) {
        const address = youtubeSource("https://www.youtube.com/watch?v=" + identity.slice(3));
        const binding = library.binding(address.id) ?? await bindLibrarySource(address, entry.name);
        await library.bindAlias(entry.id, binding.mediaId, entry.path);
        sourceBindings[entry.id] = address.id;
      } else await library.bindLocal({ key: entry.id, name: entry.name, kind: entry.kind, file: entry.file, path: entry.path });
      register(entry);
      entries.push(entry);
    } catch (error) { console.error(error); failure ??= { code: "open", name }; }
  }
  return { entries, failure };
}
