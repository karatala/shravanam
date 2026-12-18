import { afterAll, beforeAll, expect, test } from "bun:test";
import { recordWrites } from "../src/data/browser-store";
import type { LibraryRecord } from "../src/data/model";

type Saved = { rows: Map<IDBValidKey, unknown>; keyPath?: string; next: number };
type Operation = { store: string; type: string; key?: unknown };
/** A small in-memory IndexedDB: transactions work on a copy and commit it whole, so an abort leaves the saved data unchanged. */
function memoryIndexedDb() {
  const saved = new Map<string, Saved>(), log: Operation[] = [];
  const state = { writes: 0, failWriteAt: 0 };
  function transaction(names: string[]) {
    const working = new Map(names.map(name => [name, { ...saved.get(name)!, rows: new Map(structuredClone([...saved.get(name)!.rows])) }]));
    const tx: Record<string, unknown> & { oncomplete?: () => void; onabort?: () => void; error: unknown } = { error: null };
    let pending = 0, finished = false;
    const settle = () => { if (finished || pending) return; finished = true; for (const [name, store] of working) saved.set(name, store); tx.oncomplete?.(); };
    tx.abort = () => { if (finished) return; finished = true; queueMicrotask(() => tx.onabort?.()); };
    const request = <Value>(run: () => Value) => {
      const result: { result?: Value; onsuccess?: () => void } = {};
      pending++;
      queueMicrotask(() => {
        if (finished) return;
        try { result.result = run(); } catch (error) { tx.error = error; (tx.abort as () => void)(); return; }
        result.onsuccess?.();
        pending--;
        queueMicrotask(settle);
      });
      return result;
    };
    setTimeout(settle, 0);
    const sorted = (store: Saved) => [...store.rows.entries()].sort((left, right) => typeof left[0] === "number" && typeof right[0] === "number" ? left[0] - right[0] : 0);
    tx.objectStore = (name: string) => {
      const store = working.get(name)!;
      const write = (type: string, value: unknown, key?: IDBValidKey) => request(() => {
        if (++state.writes === state.failWriteAt) throw new Error("Write failed");
        const copy = structuredClone(value) as Record<string, unknown>;
        const target = key ?? (store.keyPath ? copy[store.keyPath] as IDBValidKey ?? store.next++ : store.next++);
        if (type === "add" && store.rows.has(target)) throw new Error("Key exists");
        if (store.keyPath) copy[store.keyPath] = target;
        store.rows.set(target, copy);
        log.push({ store: name, type, key: target });
        return target;
      });
      const byField = (field: "id" | "kind") => ({
        getAll: (value: string) => request(() => structuredClone(sorted(store).map(entry => entry[1] as { record: LibraryRecord }).filter(row => row.record[field] === value))),
        get: (value: string) => request(() => structuredClone(sorted(store).map(entry => entry[1] as { record: LibraryRecord }).find(row => row.record[field] === value))),
      });
      return {
        get: (key: IDBValidKey) => request(() => structuredClone(store.rows.get(key))),
        getAll: () => request(() => structuredClone(sorted(store).map(entry => entry[1]))),
        getAllKeys: () => request(() => sorted(store).map(entry => entry[0])),
        put: (value: unknown, key?: IDBValidKey) => write("put", value, key),
        add: (value: unknown, key?: IDBValidKey) => write("add", value, key),
        delete: (key: IDBValidKey) => request(() => { store.rows.delete(key); log.push({ store: name, type: "delete", key }); }),
        clear: () => request(() => { store.rows.clear(); log.push({ store: name, type: "clear" }); }),
        index: (field: "id" | "kind") => byField(field),
      };
    };
    return tx;
  }
  const indexedDB = { open() {
    const request: { result?: unknown; onupgradeneeded?: () => void; onsuccess?: () => void } = {};
    queueMicrotask(() => {
      request.result = { transaction, close() {}, createObjectStore(name: string, options: { keyPath?: string } = {}) { saved.set(name, { rows: new Map(), keyPath: options.keyPath, next: 1 }); return { createIndex() {} }; } };
      if (!saved.size) request.onupgradeneeded?.();
      request.onsuccess?.();
    });
    return request;
  } };
  return { indexedDB, log, state, rows: () => [...saved.get("records")!.rows.values()] as { key: number; record: LibraryRecord }[] };
}

const record = (id: string, title: string): LibraryRecord => ({ id, kind: "media", updatedAt: 1, value: { title, mediaType: "audio", file: null, sourceId: null } });
test("only different rows are written and the order of the next list is kept", () => {
  const rows = [{ key: 1, record: record("a", "A") }, { key: 2, record: record("b", "B") }, { key: 5, record: record("c", "C") }];
  expect(recordWrites(rows, rows.map(row => row.record))).toEqual({ changed: [], removed: [], added: [] });
  expect(recordWrites(rows, [record("a", "A"), record("b", "New"), record("c", "C"), record("d", "D")])).toEqual({ changed: [{ key: 2, record: record("b", "New") }], removed: [], added: [record("d", "D")] });
  expect(recordWrites(rows, [record("a", "A"), record("c", "C")])).toEqual({ changed: [], removed: [2], added: [] });
  // A moved record is deleted and added again at the end, so reading by key gives the next order.
  expect(recordWrites(rows, [record("b", "B"), record("a", "A"), record("c", "C")])).toEqual({ changed: [], removed: [1, 5], added: [record("a", "A"), record("c", "C")] });
  const variants = [{ key: 1, record: record("a", "Mine") }, { key: 2, record: record("a", "Theirs") }];
  expect(recordWrites(variants, [record("a", "Theirs")])).toEqual({ changed: [{ key: 1, record: record("a", "Theirs") }], removed: [2], added: [] });
});

const names = ["indexedDB", "localStorage"];
const originals = names.map(name => Object.getOwnPropertyDescriptor(globalThis, name));
const memory = memoryIndexedDb();
beforeAll(() => {
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: memory.indexedDB });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { length: 0, key: () => null, getItem: () => null, setItem() {}, removeItem() {} } });
});
afterAll(() => { names.forEach((name, idx) => { if (originals[idx]) Object.defineProperty(globalThis, name, originals[idx]!); else delete (globalThis as Record<string, unknown>)[name]; }); });

test("browser library writes touch only changed rows, keep unseen rows and fail as a whole", async () => {
  const { browserLibrary } = await import("../src/data/browser-store");
  const library = await browserLibrary();
  const files = ["one.mp3", "two.mp3", "three.mp3"].map((name, idx) => ({ name, size: 10 + idx, lastModified: 1000 + idx }));
  const bindings = [];
  for (const file of files) bindings.push(await library.openMedia(file, "audio", (await library.playbackDefaults()).generation));
  const before = memory.rows();
  expect(before.map(row => row.record.kind)).toEqual(["settings", "media", "progress", "media", "progress", "media", "progress"]);
  expect(before.every(row => row.record.revision)).toBe(true);

  memory.log.length = 0;
  await library.saveProgress(bindings[1], 42, 100, false);
  const progressKey = before.find(row => row.record.id === bindings[1].progressId)!.key;
  expect(memory.log.filter(operation => operation.store === "records")).toEqual([{ store: "records", type: "put", key: progressKey }, { store: "records", type: "put", key: progressKey }]);
  const saved = memory.rows();
  expect(saved.map(row => row.key)).toEqual(before.map(row => row.key));
  expect(saved.filter(row => row.key !== progressKey)).toEqual(before.filter(row => row.key !== progressKey));
  expect(saved.find(row => row.key === progressKey)!.record).toMatchObject({ kind: "progress", value: { position: 42, duration: 100 } });
  expect(saved.find(row => row.key === progressKey)!.record.revision!.changeId).not.toBe(before.find(row => row.key === progressKey)!.record.revision!.changeId);

  memory.log.length = 0;
  await library.saveProgress(bindings[1], 42, 100, false);
  expect(memory.log.filter(operation => operation.store === "records")).toEqual([]);

  // The second write of the same transaction fails: the first one must not stay.
  memory.log.length = 0;
  Object.assign(memory.state, { writes: 0, failWriteAt: 2 });
  await expect(library.saveProgress(bindings[0], 7, 100, false)).rejects.toBeDefined();
  memory.state.failWriteAt = 0;
  expect(memory.log.filter(operation => operation.store === "records")).toHaveLength(1);
  expect(memory.rows()).toEqual(saved);
  expect(await library.position(bindings[0])).toBe(0);

  memory.log.length = 0;
  await library.setRecordingTrashed(bindings[2].mediaId, true);
  const snapshot = await library.snapshot();
  const { trashTargets } = await import("../src/recording-trash");
  await library.purgeRecordings(trashTargets(snapshot).filter(target => target.mediaId === bindings[2].mediaId));
  expect(memory.log.some(operation => operation.type === "clear")).toBe(false);
  const after = memory.rows();
  expect(after.some(row => row.record.id === bindings[2].mediaId || row.record.id === bindings[2].progressId)).toBe(false);
  expect(after.filter(row => saved.some(old => old.key === row.key))).toEqual(saved.filter(row => after.some(kept => kept.key === row.key)));
  expect((await library.snapshot()).tombstones!.map(marker => marker.id)).toContain(bindings[2].mediaId);

  const incoming = await library.snapshot(), other = "b" + "1".repeat(32);
  const edited = { ...incoming, records: incoming.records.map(item => item.id === bindings[0].mediaId && item.kind === "media" ? { ...item, updatedAt: item.updatedAt + 5, revision: { changeId: `${other}-1`, clock: { ...item.revision!.clock, [other]: 1 } }, value: { ...item.value, title: "Renamed" } } : item) };
  memory.log.length = 0;
  expect(await library.importLibrary(edited, true)).toBe(true);
  expect(memory.log.some(operation => operation.type === "clear")).toBe(false);
  const merged = await library.snapshot();
  expect(merged.records.filter(item => item.id === bindings[0].mediaId).map(item => item.kind === "media" && item.value.title)).toContain("Renamed");
  expect(await library.position(await library.openMedia(files[1], "audio", (await library.playbackDefaults()).generation))).toBe(42);
});