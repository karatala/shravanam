import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { createLibraryStore } from "../desktop/library-store.js";
import { encodeArchive, decodeArchive, mergeLibraries } from "../src/data/archive";
import { newSyncState, stampLocalChanges, conflictChoices } from "../src/data/causal";
import { canonical, validateLibrary, type Library } from "../src/data/model";
import { validLibraryCommand, validLibrarySave, groupedHistory } from "../src/library";
import { nextRecordingState, recordingStateCommand, purgeRecordingData, recordingStateId, trashRecordingCommand, trashTargets, trashedRecordings, isRecordingTrashed, verifyTrashTargets } from "../src/recording-trash";
import { savedItemGroups, savedKinds } from "../src/saved-items";
import { collectPlayback, newAndroidRecords, readAndroidRecords } from "../src/data/android-records";

const device = "d" + "a".repeat(32), otherDevice = "d" + "b".repeat(32);
const base: Library = validateLibrary({ schemaVersion: 1, records: [
  { id: "book", kind: "media", updatedAt: 1, value: { title: "My full recording title", mediaType: "audio", sourceId: null, file: { name: "book.mp3", size: 12, lastModified: 1 } } },
  { id: "mark", kind: "bookmark", updatedAt: 2, value: { mediaId: "book", time: 12, label: "Keep me" } },
  { id: "note", kind: "note", updatedAt: 2, value: { targetId: "book", text: "My notes", time: null } },
  { id: "progress", kind: "progress", updatedAt: 2, value: { mediaId: "book", position: 30, duration: 100, completed: false } },
  { id: "session", kind: "history", updatedAt: 2, value: { mediaId: "book", startedAt: 1000, endedAt: 61000, from: 0, to: 60 } },
  { id: "list", kind: "playlist", updatedAt: 2, value: { title: "My playlist", mediaIds: ["book"] } },
] });
function stateChange(library: Library, trashed: boolean, updatedAt: number) {
  const command = trashRecordingCommand("book", trashed);
  return validateLibrary({ ...library, records: [{ id: command.id!, kind: command.kind, updatedAt, value: command.value }, ...library.records.filter(record => record.id !== command.id)] });
}

test("soft trash commands have a bounded stable identity and strict media references", () => {
  const longest = "m".repeat(96), command = trashRecordingCommand(longest, true);
  expect(command.id).toHaveLength(67); expect(command.id).toMatch(/^rs-[a-f0-9]{64}$/);
  expect(command.id).toBe(recordingStateId(longest)); expect(validLibraryCommand(command)).toBe(true);
  expect(command.id).toBe("rs-" + createHash("sha256").update(longest).digest("hex"));
  expect(validLibraryCommand({ ...command, id: "arbitrary" })).toBe(false);
  expect(validLibraryCommand({ ...command, value: { mediaId: longest, trashed: "yes" } })).toBe(false);
  expect(validLibrarySave(base, trashRecordingCommand("missing", true))).toBe(false);
  expect(validLibrarySave({ ...base, records: [{ id: recordingStateId("book"), kind: "note", updatedAt: 1, value: { targetId: "book", time: null, text: "Reserved identity collision" } }, ...base.records] }, trashRecordingCommand("book", true))).toBe(false);
  expect(() => stateChange({ schemaVersion: 1, records: [] }, true, 2)).toThrow();
  expect(() => validateLibrary({ ...base, records: [{ id: "state", kind: "recording-state", updatedAt: 2, value: { mediaId: "book", trashed: true, purge: true } }, ...base.records] })).toThrow();
});

test("archive import and retained recovery reject a noncanonical trash identity, including the packaged runtime", async () => {
  const hidden = stateChange(base, true, 3), malformed = structuredClone(hidden);
  malformed.records.find(record => record.kind === "recording-state")!.id = "foreign-trash-state";
  expect(() => validateLibrary(malformed)).toThrow("identity");
  expect(() => mergeLibraries(base, malformed)).toThrow("identity");
  const store = { ...newAndroidRecords(device), library: base, previous: { createdAt: 4, library: malformed } };
  expect(() => readAndroidRecords(JSON.stringify(store))).toThrow("identity");
  const { sha256, ...body } = JSON.parse(await encodeArchive(hidden));
  body.payload = malformed;
  const archive = JSON.stringify({ ...body, sha256: createHash("sha256").update(canonical(body)).digest("hex") });
  await expect(decodeArchive(archive)).rejects.toThrow("identity");
  const bundled = await Bun.build({ entrypoints: ["src/android-background-runtime.ts"], format: "iife", target: "browser", write: false });
  expect(bundled.success).toBe(true);
  const script = ts.transpileModule(await bundled.outputs[0].text(), { compilerOptions: { target: ts.ScriptTarget.ES5, module: ts.ModuleKind.None, downlevelIteration: true } }).outputText;
  const context: { shravanamBackground?: (request: string, host: (operation: string, value: string) => string) => string } = {};
  runInNewContext("Uint8Array.from = undefined", context);
  runInNewContext(script, context);
  const host = (operation: string, value: string) => operation === "sha256" ? createHash("sha256").update(value).digest("hex") : JSON.stringify(new URL(value));
  const packaged = (library: typeof hidden) => JSON.parse(context.shravanamBackground!(JSON.stringify({ type: "project-clear", store: JSON.stringify({ ...newAndroidRecords(device), library }), expectedPending: { positions: {} } }), host));
  expect(packaged(hidden).cleared).toBe(false);
  expect(() => packaged(malformed)).toThrow("identity");
});

test("trash hides browse cards only, keeps every linked record, and archives restore as a causal descendant", async () => {
  const sync = newSyncState(), first = stampLocalChanges({ schemaVersion: 1, records: [] }, base, device, sync);
  const hidden = stampLocalChanges(first, stateChange(first, true, 3), device, sync);
  expect(isRecordingTrashed(hidden, "book")).toBe(true); expect(trashedRecordings(hidden).map(record => record.id)).toEqual(["book"]);
  expect(savedItemGroups(hidden, savedKinds, "")).toEqual([]); expect(groupedHistory(hidden, "")).toEqual([]);
  expect(hidden.records.filter(record => record.kind !== "recording-state")).toEqual(first.records);
  const archive = (await decodeArchive(await encodeArchive(hidden))).payload;
  expect(archive).toEqual(hidden); expect(archive.records.some(record => record.kind === "playlist" && record.value.mediaIds.includes("book"))).toBe(true);
  const restored = stampLocalChanges(archive, stateChange(archive, false, 4), device, sync);
  expect(restored.tombstones).toBeUndefined(); expect(isRecordingTrashed(restored, "book")).toBe(false);
  expect(savedItemGroups(restored, savedKinds, "")[0].title).toBe("My full recording title");
  expect(groupedHistory(restored, "")[0].listenedSeconds).toBe(60);
  expect(isRecordingTrashed(mergeLibraries(restored, hidden, true).library, "book")).toBe(false);
  const concurrent = stampLocalChanges(hidden, stateChange(hidden, false, 5), otherDevice, newSyncState());
  const local = stampLocalChanges(hidden, stateChange(hidden, true, 6), device, sync);
  expect(conflictChoices(mergeLibraries(local, concurrent).library, recordingStateId("book"))).toHaveLength(2);
});

test("desktop persists trash and restore without removing a bound file or changing its notes and playback position", async () => {
  await mkdir(resolve("tmp"), { recursive: true });
  const directory = await mkdtemp(join(resolve("tmp"), "recording-trash-")), path = join(directory, "book.mp3");
  await writeFile(path, "keep audio");
  const store = await createLibraryStore(directory);
  const binding = await store.bindLocal({ key: "book-file", name: "book.mp3", path, kind: "audio", file: { name: "book.mp3", size: 10, lastModified: 1 } });
  await store.saveProgress(binding, 42, 100, false);
  await store.put("note", { targetId: binding.mediaId, text: "Keep this annotation", time: 12 });
  const before = canonical(store.snapshot().records);
  const command = trashRecordingCommand(binding.mediaId, true);
  await store.put(command.kind, command.value, command.id);
  const reopened = await createLibraryStore(directory);
  expect(isRecordingTrashed(reopened.snapshot(), binding.mediaId)).toBe(true);
  expect(await readFile(path, "utf8")).toBe("keep audio"); expect(reopened.position(reopened.binding("book-file"))).toBe(42);
  expect(canonical(reopened.snapshot().records.filter(record => record.kind !== "recording-state"))).toBe(before);
  await reopened.put(command.kind, { ...command.value, trashed: false }, command.id);
  expect(isRecordingTrashed((await createLibraryStore(directory)).snapshot(), binding.mediaId)).toBe(false);
});

test("permanent deletion removes only reviewed trash entries and the links to them", () => {
  const hidden = stateChange(base, true, 3);
  const targets = trashTargets(hidden);
  expect(validLibraryCommand({ type: "purge-recordings", targets })).toBe(true);
  expect(validLibraryCommand({ type: "purge-recordings", targets: [...targets, ...targets] })).toBe(false);
  expect(() => verifyTrashTargets(stateChange(hidden, false, 4), targets)).toThrow("changed");
  expect(() => verifyTrashTargets(stateChange(hidden, true, 4), targets)).toThrow("changed");
  expect(() => verifyTrashTargets(hidden, targets, "book")).toThrow("Open another recording");
  const withReferences: Library = validateLibrary({ ...hidden, records: [
    ...hidden.records,
    { id: "another", kind: "media", updatedAt: 1, value: { title: "Keep", mediaType: "audio", sourceId: null, file: null } },
    { id: "excerpt", kind: "text", updatedAt: 1, value: { targetId: "book", role: "subtitle", language: "en", original: "Phrase", edited: null, cues: [{ start: 0, end: 1, text: "Phrase" }] } },
    { id: "cross-note", kind: "note", updatedAt: 1, value: { targetId: "another", time: null, text: "Independent note", fragment: { textId: "excerpt", start: 0, end: 1, quote: "Phrase" } } },
    { id: "channel-list", kind: "playlist", updatedAt: 1, value: { title: "Channel", mediaIds: ["another", "book"], sourceId: "channel" } },
    { id: "channel", kind: "source", updatedAt: 1, value: { title: "Channel", url: "https://www.youtube.com/playlist?list=PLabcdefghij", sourceType: "playlist", feed: { subscription: { enabled: false, intervalHours: 24, autoDownload: "off", quality: 720 }, playlistId: "channel-list", items: [{ mediaId: "book", index: 1 }, { mediaId: "another", index: 2 }] } } },
  ] });
  const ids = verifyTrashTargets(withReferences, targets);
  const result = purgeRecordingData(withReferences, ids);
  expect(result.records.map(record => record.id)).toEqual(["list", "another", "cross-note", "channel-list", "channel"]);
  expect(result.records.find(record => record.id === "cross-note")?.value).toEqual({ targetId: "another", time: null, text: "Independent note" });
  expect(result.records.find(record => record.id === "channel-list")?.value).toMatchObject({ mediaIds: ["another"] });
  expect(result.records.find(record => record.id === "channel")?.value).toMatchObject({ feed: { items: [{ mediaId: "another", index: 2 }] } });
});

test("desktop purge preserves the source file and local recovery cannot resurrect purged records", async () => {
  const directory = await mkdtemp(join(resolve("tmp"), "recording-purge-")), path = join(directory, "book.mp3");
  await writeFile(path, "keep audio");
  const store = await createLibraryStore(directory);
  const binding = await store.bindLocal({ key: "book-file", name: "book.mp3", path, kind: "audio", file: { name: "book.mp3", size: 10, lastModified: 1 } });
  await store.saveProgress(binding, 42, 100, false);
  const command = trashRecordingCommand(binding.mediaId, true);
  await store.put(command.kind, command.value, command.id);
  const before = store.snapshot(), targets = trashTargets(before);
  await store.importLibrary({ schemaVersion: 1, records: [{ id: "list-alone", kind: "playlist", updatedAt: 10, value: { title: "Unrelated list", mediaIds: [] } }] }, false);
  expect(store.recovery()?.library.records.some(record => record.id === binding.mediaId)).toBe(true);
  await expect(store.purgeRecordings(targets, binding.mediaId)).rejects.toThrow("Open another recording");
  await store.purgeRecordings(targets);
  const reopened = await createLibraryStore(directory);
  const after = reopened.snapshot();
  expect(after.records.map(record => record.kind)).toEqual(["settings", "playlist"]);
  expect(after.tombstones?.map(record => record.kind)).toEqual(["media", "progress", "recording-state"]);
  expect(mergeLibraries(after, before, true).library.records.some(record => record.id === binding.mediaId)).toBe(false);
  expect(reopened.recovery()?.library.records.some(record => record.id === binding.mediaId)).toBe(false);
  expect(reopened.purgedBindingKeys()).toEqual(new Set(["book-file"]));
  expect(reopened.binding("book-file")).toBeUndefined();
  expect(await readFile(path, "utf8")).toBe("keep audio");
  await reopened.purgeRecordings(targets);
  expect(reopened.snapshot()).toEqual(after);
});

test("Android collection acknowledges old history without recreating a purged recording", async () => {
  const saved = newAndroidRecords(device), fileId = "a".repeat(64);
  const file = { id: fileId, kind: "audio" as const, name: "book.mp3", file: { name: "book.mp3", size: 12, lastModified: 1 }, position: 13, duration: 100, completed: false };
  const settings = { speed: 1, backward: 15, forward: 30 };
  const facts = { files: [file], currentId: fileId, settings, history: [] };
  await collectPlayback(saved, facts, 20);
  const initial = stampLocalChanges({ schemaVersion: 1, records: [] }, saved.library, saved.deviceId, newSyncState());
  const binding = saved.bindings[fileId];
  saved.library = stampLocalChanges(initial, purgeRecordingData(initial, new Set([binding.mediaId])), saved.deviceId, newSyncState());
  const next = { ...facts, history: [{ id: "h-android-old", file, value: { mediaId: fileId, startedAt: 0, endedAt: 40, from: 0, to: 20 } }] };
  expect(await collectPlayback(saved, next, 50)).toEqual({ "h-android-old": 40 });
  expect(saved.library.records.map(record => record.kind)).toEqual(["settings"]);
});

test("listened mark and trash state keep each other", () => {
  expect(nextRecordingState("book", undefined, { listened: true })).toEqual({ mediaId: "book", trashed: false, listened: true });
  expect(nextRecordingState("book", { mediaId: "book", trashed: false, listened: true }, { trashed: true })).toEqual({ mediaId: "book", trashed: true, listened: true });
  expect(nextRecordingState("book", { mediaId: "book", trashed: true, listened: false }, { listened: null })).toEqual({ mediaId: "book", trashed: true });
  const library: Library = { schemaVersion: 1, records: [{ id: "book", kind: "media", updatedAt: 1, value: { title: "Book", mediaType: "audio", file: null, sourceId: null } }, { id: recordingStateId("book"), kind: "recording-state", updatedAt: 2, value: { mediaId: "book", trashed: false, listened: true } }] };
  expect(trashRecordingCommand("book", true, library).value).toEqual({ mediaId: "book", trashed: true, listened: true });
  expect(recordingStateCommand(library, "book", { listened: false }).value).toEqual({ mediaId: "book", trashed: false, listened: false });
  expect(() => validateLibrary({ ...library, records: [library.records[0], { ...library.records[1], value: { mediaId: "book", trashed: false, listened: "yes" } } as never] })).toThrow();
});