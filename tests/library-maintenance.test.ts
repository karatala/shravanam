import { expect, test } from "bun:test";
import { encodeArchive, decodeArchive } from "../src/data/archive";
import { due, defaultSchedule, maintainLibrary, type MaintenanceStorage } from "../src/data/library-maintenance";
import type { Library } from "../src/data/model";

function memory() {
  const data = new Map<string, { version: number; data: string }>();
  const store: MaintenanceStorage = {
    async read(name) { return data.get(name) ?? { version: 0, data: null }; },
    async write(name, version, text) {
      if (version !== (data.get(name)?.version ?? 0)) throw Error("concurrent write");
      data.set(name, { version: version + 1, data: text }); return version + 1;
    },
  };
  return { data, store };
}
function sample(speed: number): Library {
  return { schemaVersion: 1, records: [{ kind: "settings", id: "playback-settings", updatedAt: 123, value: { speed, backward: 15, forward: 30 } }] };
}

test("scheduled tasks start disabled, run when overdue and keep verified versions separately from the active library", async () => {
  const { store } = memory();
  let speed = 1;
  const exportData = () => encodeArchive(sample(speed));
  const state = await maintainLibrary(store, { type: "state" }, exportData);
  expect(state.settings).toEqual(defaultSchedule);
  expect(due(0, null, 3600000)).toBe(false);
  expect(due(60, 1000, 3600999)).toBe(false);
  expect(due(60, 1000, 3601000)).toBe(true);
  const initial = await maintainLibrary(store, { type: "create" }, exportData);
  expect((await maintainLibrary(store, { type: "create" }, exportData)).backups).toEqual(initial.backups);
  speed = 2;
  const later = await maintainLibrary(store, { type: "create" }, exportData);
  expect(later.backups).toHaveLength(2);
  const read = await maintainLibrary(store, { type: "read", id: initial.backups![0].id }, exportData);
  expect((await decodeArchive(read.archive!)).payload).toEqual(sample(1));
  await maintainLibrary(store, { type: "settings", key: "count", value: 1 }, exportData);
  await expect(maintainLibrary(store, { type: "create" }, async () => "incomplete")).rejects.toThrow();
  expect((await maintainLibrary(store, { type: "state" }, exportData)).backups).toHaveLength(2);
  expect((await maintainLibrary(store, { type: "create" }, exportData)).backups).toHaveLength(1);
});

test("damaged backup history cannot be restored or rotated", async () => {
  const { data, store } = memory();
  const exportData = () => encodeArchive(sample(1));
  const saved = await maintainLibrary(store, { type: "create" }, exportData);
  const corrupt = data.get("backup")!;
  corrupt.data = corrupt.data.replace('"speed":1', '"speed":3');
  await expect(maintainLibrary(store, { type: "read", id: saved.backups![0].id }, exportData)).rejects.toThrow();
  await expect(maintainLibrary(store, { type: "create" }, exportData)).rejects.toThrow();
  expect(data.get("backup")).toBe(corrupt);
});
