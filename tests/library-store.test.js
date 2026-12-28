import { expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createLibraryStore } from "../desktop/library-store.js";
import { linkSource, openLibraryTables } from "../desktop/library-tables.js";
import { openLibraryStore } from "./open-library.ts";
import { canonical } from "../src/data/model.ts";

async function profile() {
  await mkdir(resolve("tmp"), { recursive: true });
  return mkdtemp(join(resolve("tmp"), "library-store-"));
}
const values = (library, kind) => library.snapshot().records.filter(record => record.kind === kind).map(record => record.value);
const url = "https://www.youtube.com/watch?v=jNQXAC9IVRw";
const online = { key: linkSource(url).id, title: "Shared video", url, kind: "video" };
const local = { key: "file-a", name: "Book.mp3", kind: "audio", file: { name: "Book.mp3", size: 512, lastModified: 1000 } };

test("removing confirmed bookmarks removes named and unnamed entries and keeps a recoverable library snapshot", async () => {
  const directory = await profile();
  const library = await openLibraryStore(directory);
  const { mediaId } = await library.bindLocal(local);
  const unnamed = await library.put("bookmark", { mediaId, time: 10, label: "" });
  const named = await library.put("bookmark", { mediaId, time: 20, label: "Remove after confirmation" });
  const kept = await library.put("bookmark", { mediaId, time: 30, label: "Keep this" });
  await library.removeBookmarks([unnamed.id, named.id]);
  expect(library.snapshot().records.some(record => record.id === unnamed.id)).toBe(false);
  expect(library.snapshot().records.some(record => record.id === named.id)).toBe(false);
  expect(library.snapshot().records.some(record => record.id === kept.id)).toBe(true);
  expect(library.recovery().library.records.some(record => record.id === unnamed.id)).toBe(true);
  const reopened = await openLibraryStore(directory), times = () => values(reopened, "bookmark").map(value => value.time).sort((first, second) => first - second);
  expect(times()).toEqual([30]);
  await reopened.restorePrevious(canonical(reopened.recovery()));
  expect(times()).toEqual([10, 20, 30]);
});

test("a downloaded file shares the recording of its address, and an archive has no paths of this device", async () => {
  const directory = await profile(), mediaPath = join(directory, "download.mp3");
  await writeFile(mediaPath, "media");
  const library = await openLibraryStore(directory), sourceBinding = await library.bindSource(online);
  await library.saveProgress(sourceBinding, 42, 100, false);
  await library.bindAlias("download-a", sourceBinding.mediaId, mediaPath);
  expect(library.binding("download-a")).toEqual(sourceBinding);
  expect(library.resolve(sourceBinding.mediaId).path).toBe(mediaPath);
  const archive = await library.exportArchive();
  expect(archive).not.toContain(JSON.stringify(directory).slice(1, -1));
  expect(archive).not.toContain("download-a");
  expect(archive).toContain(online.url);
  const reopened = await openLibraryStore(directory), binding = reopened.binding(reopened.resolve(sourceBinding.mediaId).key);
  expect(binding.mediaId).toBe(sourceBinding.mediaId);
  expect(reopened.resolve(binding.mediaId).path).toBe(mediaPath);
  expect(reopened.position(binding)).toBe(42);
});

test("native imports preserve text variants, repeat safely, and restore with stale-player protection", async () => {
  const library = await openLibraryStore(await profile());
  const binding = await library.bindLocal(local);
  const note = await library.put("note", { targetId: binding.mediaId, text: "Local note", time: null });
  await library.put("playlist", { title: "My list", mediaIds: [binding.mediaId] });
  const incoming = library.snapshot();
  incoming.records.find(record => record.id === note.id).value.text = "Other device note";
  delete incoming.records.find(record => record.id === note.id).revision; // A legacy archive has unknown ancestry.
  const result = await library.importLibrary(incoming);
  expect(result.conflicts).toBe(1);
  const texts = () => values(library, "note").map(value => value.text);
  // A recording has one note (2026-12-28): the two versions become its two paragraphs, so nothing is lost.
  expect(texts()).toEqual(["Local note\n\nOther device note"]);
  await expect(library.saveProgress(binding, 99, 100, false)).rejects.toMatchObject({ code: "changed" });
  expect((await library.importLibrary(incoming)).changed).toBe(false);
  const recovery = canonical(library.recovery());
  await library.restorePrevious(recovery);
  expect(texts()).toEqual(["Local note"]);
  expect(library.generation()).toBe(2);
  await library.restorePrevious(canonical(library.recovery()));
  expect(texts()).toEqual(["Local note\n\nOther device note"]);
});

test("a recording has one position, and an import replaces it only when the person prefers the imported data", async () => {
  const first = await openLibraryStore(await profile());
  const second = await openLibraryStore(await profile());
  const firstBinding = await first.bindSource(online);
  await first.saveProgress(firstBinding, 100, 200, false);
  await second.importArchive(await first.exportArchive());
  const secondBinding = await second.bindSource(online);
  expect(secondBinding.mediaId).toBe(firstBinding.mediaId);
  expect(second.position(secondBinding)).toBe(100);
  await second.saveProgress(secondBinding, 20, 200, false);
  const archive = await second.exportArchive();
  await first.saveProgress(first.binding(online.key), 110, 200, false);
  await first.importArchive(archive);
  expect(first.position(first.binding(online.key))).toBe(110);
  await first.importArchive(archive, true);
  expect(first.position(first.binding(online.key))).toBe(20);
});

test("restoring an older version replaces later records and retains them in the previous recovery slot", async () => {
  const library = await openLibraryStore(await profile());
  const before = library.snapshot();
  await library.bindSource(online);
  const newer = library.snapshot();
  await library.replaceLibrary(before);
  expect(library.snapshot().records.map(({revision, ...record}) => record)).toEqual(before.records.map(({revision, ...record}) => record));
  expect(library.recovery().library).toEqual(newer);
  await library.restorePrevious(canonical(library.recovery()));
  expect(values(library, "media")).toEqual(newer.records.filter(record => record.kind === "media").map(record => record.value));
});

test("native file matching uses complete metadata and never titles alone", async () => {
  const first = await openLibraryStore(await profile());
  const firstBinding = await first.bindLocal(local);
  const second = await openLibraryStore(await profile());
  await second.importArchive(await first.exportArchive());
  const relocated = await second.bindLocal({ ...local, key: "relocated-file", path: join(await profile(), local.name) });
  expect(relocated.mediaId).toBe(firstBinding.mediaId);
  const changed = await second.bindLocal({ ...local, key: "changed-file", file: { ...local.file, size: 1024 } });
  expect(changed.mediaId).not.toBe(firstBinding.mediaId);
});

test("invalid native edits and damaged archives leave current and recovery data intact", async () => {
  const directory = await profile();
  const library = await openLibraryStore(directory);
  await library.bindLocal(local);
  const before = canonical(library.snapshot());
  await expect(library.put("note", { targetId: "missing-record", text: "Unbound", time: null })).rejects.toMatchObject({ code: "reference" });
  const archive = JSON.parse(await library.exportArchive());
  archive.payload.records.find(record => record.kind === "media").value.title = "Tampered";
  await expect(library.importArchive(JSON.stringify(archive))).rejects.toMatchObject({ code: "integrity" });
  expect(canonical(library.snapshot())).toBe(before);
  expect(library.recovery()).toBeNull();
  expect(values(await openLibraryStore(directory), "media")).toMatchObject([{ title: local.name }]);
});

test("a failed write does not change memory or the saved library", async () => {
  const directory = await profile(), tables = await openLibraryTables(directory);
  try {
    let full = false;
    const library = await createLibraryStore({ ...tables, save: async (before, draft) => { if (full) throw new Error("The disk is full"); return tables.save(before, draft); } });
    const binding = await library.bindLocal(local), before = canonical(library.snapshot());
    full = true;
    await expect(library.saveProgress(binding, 30, 60, false)).rejects.toMatchObject({ code: "storage" });
    expect(canonical(library.snapshot())).toBe(before);
    full = false;
    await library.saveProgress(binding, 30, 60, false);
    expect(library.position(binding)).toBe(30);
  } finally { tables.close(); }
});
