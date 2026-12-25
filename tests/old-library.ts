import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { stampLocalChanges, newSyncState } from "../src/data/causal";
import type { FileIdentity, Library, LibraryRecord } from "../src/data/model";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");

/** Writes library.json of an earlier version, for the tests of the first start. */
export function oldLibrary() {
  const prefix = `d${hash(String(Math.random())).slice(0, 32)}`, library: Library = { schemaVersion: 1, records: [] }, bindings: Record<string, { mediaId: string; progressId: string; path?: string; source?: string }> = {};
  let counter = 0;
  const put = (kind: string, value: object, id = `${prefix}-${(++counter).toString(36)}`) => { library.records = [...library.records.filter(record => record.id !== id), { id, kind, updatedAt: Date.now(), value } as LibraryRecord]; return id; };
  function bind(key: string, mediaId: string, access: { path?: string; source?: string }) {
    const progressId = `p-${hash(`${prefix}:${mediaId}`)}`;
    put("progress", { mediaId, position: 0, duration: 0, completed: false }, progressId);
    return bindings[key] = { mediaId, progressId, ...access };
  }
  put("settings", { speed: 1, backward: 15, forward: 30 }, "playback-settings");
  return {
    bindLocal: ({ key, name, file, path }: { key: string; name: string; file: FileIdentity; path?: string }) => bind(key, put("media", { title: name, mediaType: "audio", file, sourceId: null }), path ? { path } : {}),
    bindSource({ key, url, title }: { key: string; url: string; title: string }) {
      const sourceId = put("source", { title, url, sourceType: "video" }, `s-${hash(url)}`);
      return bind(key, put("media", { title, mediaType: "video", file: null, sourceId }, `m-${hash(url)}`), { source: url });
    },
    saveProgress: (binding: { mediaId: string; progressId: string }, position: number, duration: number) => put("progress", { mediaId: binding.mediaId, position, duration, completed: false }, binding.progressId),
    put,
    async save(profile: string) {
      const sync = newSyncState(), stamped = stampLocalChanges({ schemaVersion: 1, records: [] }, library, prefix, sync);
      await writeFile(join(profile, "library.json"), JSON.stringify({ version: 1, identity: { prefix, counter, generation: 0, revision: 0 }, library: stamped, bindings, previous: null, migrated: true, sync }));
    },
  };
}
