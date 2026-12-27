import { expect, test } from "bun:test";
import { collectPlayback, newAndroidRecords, playerChanges, readAndroidRecords, rememberOmitted } from "../src/data/android-records";
import { decodeArchive, encodeArchive, hashText, mergeLibraries } from "../src/data/archive";
import { defaultSettings, type Library } from "../src/data/model";
import type { NativeFile, PlaybackFacts } from "../src/android-data";

const file: NativeFile = { id: "f".repeat(64), name: "Разговор", kind: "video", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", position: 7773, duration: 11200, completed: false };
const facts: PlaybackFacts = { currentId: file.id, files: [file], settings: defaultSettings, history: [] };

test("a native checkpoint and a retry of the same background history produce one portable position and one span", async () => {
  const store = newAndroidRecords();
  const sample = { ...facts, history: [{ id: "h-android-ab-1", file, value: { mediaId: file.id, startedAt: 10, endedAt: 20, from: 7, to: 8 } }] };
  await collectPlayback(store, sample, 100);
  const first = JSON.stringify(store);
  expect(await collectPlayback(store, sample, 200)).toEqual({ "h-android-ab-1": 20 });
  expect(JSON.stringify(store)).toBe(first);
  const library = (await decodeArchive(await encodeArchive(store.library))).payload;
  const mediaId = "m-" + await hashText(file.url!);
  expect(library.records.find(record => record.kind === "progress")?.value).toEqual({ mediaId, position: 7773, duration: 11200, completed: false });
  expect(library.records.find(record => record.kind === "history")?.value).toEqual({ ...sample.history[0].value, mediaId });
  expect(JSON.stringify(library)).not.toContain(file.id);
});

test("replacing the library survives the next native checkpoint and a fresh real playback can add the recording back", async () => {
  const store = newAndroidRecords();
  await collectPlayback(store, facts, 10);
  const original = store.library;
  const empty: Library = { schemaVersion: 1, records: [] };
  rememberOmitted(store, empty, facts);
  store.library = empty;
  const reopened = readAndroidRecords(JSON.stringify(store));
  await collectPlayback(reopened, facts, 20);
  expect(reopened.library).toEqual(empty);
  await collectPlayback(reopened, { ...facts, files: [{ ...file, position: 20 }] }, 30);
  expect(reopened.library.records.find(record => record.kind === "progress")?.value).toMatchObject({ position: 20 });
  const projection = playerChanges(reopened, reopened.library, original);
  expect(projection?.positions[file.id].position).toBe(7773);
});

test("an imported device's rewind stays selectable without changing the current phone position", async () => {
  const phone = newAndroidRecords(), laptop = newAndroidRecords();
  await collectPlayback(phone, facts, 10);
  await collectPlayback(laptop, { ...facts, files: [{ ...file, position: 60 }] }, 20);
  const incoming = mergeLibraries(phone.library, laptop.library).library;
  expect(incoming.records.filter(record => record.kind === "progress").map(record => record.value.position)).toEqual([7773, 60]);
  expect(playerChanges(phone, phone.library, incoming)).toBeNull();
});

test("a position equal at the precision of the tables keeps its time, so it does not become later than the same position of another device", async () => {
  const store = newAndroidRecords();
  await collectPlayback(store, { ...facts, files: [{ ...file, position: 7773, duration: 11200 }] }, 100);
  // The tables give back the rounded duration, and the service reports its fraction again.
  await collectPlayback(store, { ...facts, files: [{ ...file, position: 7773.02, duration: 11199.7 }] }, 200);
  expect(store.library.records.find(record => record.kind === "progress")?.updatedAt).toBe(100);
  await collectPlayback(store, { ...facts, files: [{ ...file, position: 7774, duration: 11200 }] }, 300);
  expect(store.library.records.find(record => record.kind === "progress")).toMatchObject({ updatedAt: 300, value: { position: 7774 } });
});

test("a float speed of the service becomes the 0.01 step of the application in the library", async () => {
  const store = newAndroidRecords();
  await collectPlayback(store, { ...facts, settings: { ...defaultSettings, speed: Math.fround(0.8) } }, 10);
  const saved = store.library.records.find(record => record.kind === "settings");
  expect(saved?.kind === "settings" && saved.value.speed).toBe(0.8);
});