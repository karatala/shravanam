/** A small IndexedDB in memory. A transaction works on a copy and saves it as a whole, so an abort leaves the saved data unchanged. Transactions of one database run one after another. */
/** A browser can save a file handle. A handle of a test is an object with functions, so it is kept as it is. */
function copyValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(copyValue);
  if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return structuredClone(value);
  return "getFile" in value ? value : Object.fromEntries(Object.entries(value).map(([name, item]) => [name, copyValue(item)]));
}
type Store = { rows: Map<IDBValidKey, unknown>; keyPath?: string; next: number };
export function memoryIndexedDb() {
  const databases = new Map<string, Map<string, Store>>(), log: { database: string; store: string; type: "put" | "delete"; key: IDBValidKey }[] = [];
  const state = { failNextWrite: false }, queues = new Map<string, Promise<void>>();
  function open(name: string) {
    const request: Record<string, any> = {};
    setTimeout(() => {
      const fresh = !databases.has(name), stores = databases.get(name) ?? new Map<string, Store>();
      let aborted = false;
      request.result = {
        close() {},
        createObjectStore(store: string, options: { keyPath?: string } = {}) { stores.set(store, { rows: new Map(), keyPath: options.keyPath, next: 1 }); return { createIndex() {} }; },
        transaction(names: string | string[], mode = "readonly") {
          const tx: Record<string, any> = { error: null }, pending: (() => void)[] = [];
          let working: Map<string, Store>, finished = false;
          tx.abort = () => { finished = true; };
          tx.objectStore = (store: string) => {
            const ask = (action: (saved: Store) => unknown) => { const asked: Record<string, any> = {}; pending.push(() => { asked.result = action(working.get(store)!); asked.onsuccess?.(); }); return asked; };
            const write = (type: "put" | "delete", key: IDBValidKey | undefined, value?: unknown) => ask(saved => {
              if (mode !== "readwrite") throw new Error("ReadOnlyError");
              if (state.failNextWrite) { state.failNextWrite = false; tx.error = new Error("QuotaExceededError"); finished = true; return; }
              const target = key ?? saved.next++;
              if (type === "delete") saved.rows.delete(target); else saved.rows.set(target, copyValue(saved.keyPath ? { ...value as object, [saved.keyPath]: target } : value));
              log.push({ database: name, store, type, key: target });
              return target;
            });
            return { get: (key: IDBValidKey) => ask(saved => copyValue(saved.rows.get(key))), getAll: () => ask(saved => copyValue([...saved.rows.values()])), getAllKeys: () => ask(saved => [...saved.rows.keys()]), put: (value: unknown, key?: IDBValidKey) => write("put", key, value), add: (value: unknown, key?: IDBValidKey) => write("put", key, value), delete: (key: IDBValidKey) => write("delete", key) };
          };
          queues.set(name, (queues.get(name) ?? Promise.resolve()).then(async () => {
            working = new Map([names].flat().map(store => { const saved = stores.get(store)!; return [store, { ...saved, rows: new Map(saved.rows) }]; }));
            await Promise.resolve();
            while (pending.length && !finished) pending.shift()!();
            if (finished) { tx.onabort?.(); return; }
            for (const [store, saved] of working) stores.set(store, saved);
            tx.oncomplete?.();
          }));
          return tx;
        },
      };
      if (fresh) { request.transaction = { abort() { aborted = true; } }; request.onupgradeneeded?.(); }
      if (aborted) { request.error = new Error("AbortError"); request.onerror?.(); return; }
      databases.set(name, stores);
      request.onsuccess?.();
    });
    return request;
  }
  return { indexedDB: { open }, log, state, names: () => [...databases.keys()], rows: (database: string, store: string) => databases.get(database)!.get(store)!.rows, clear: () => databases.clear() };
}
export function memoryLocalStorage(saved: Record<string, string> = {}) {
  return { get length() { return Object.keys(saved).length; }, key: (idx: number) => Object.keys(saved)[idx] ?? null, getItem: (key: string) => saved[key] ?? null, setItem(key: string, value: string) { saved[key] = value; }, removeItem(key: string) { delete saved[key]; } };
}
