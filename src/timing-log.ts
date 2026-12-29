import { recordLog } from "./app-log";

/** Times of actions in this window, as in Rachana (src/infrastructure/timing-log.ts). Only fixed operation names are kept: no titles, addresses or paths. The times stay in memory. */
export type TimingStat = { name: string; count: number; failed: number; totalMs: number; minMs: number; maxMs: number; lastMs: number; lastTime: number };
export type TimingEntry = { id: number; name: string; ms: number; time: number; failed: boolean; parent: string | null; depth: number };
type Operation = { id: number; parent: string | null; depth: number; start: number };

/** Longer operations go to the log as warnings. */
export const slowOperationMs = 500;
const blockedMs = 200, recentLimit = 300, notifyDelayMs = 250;
const active = new Map<number, string>(), stats = new Map<string, TimingStat>(), listeners = new Set<() => void>();
let recent: TimingEntry[] = [], nextId = 0, notifyTimer: ReturnType<typeof setTimeout> | null = null;

/** The interface repeats these requests by itself. They have a line in the table, but the list of last actions would show only them. */
const repeats = (name: string) => name !== "library.state" && /\.(state|activity|saveProgress|getDownloads|\w+State)$/.test(name);
/** The time of a system window that waits for the person is not a time of the application. */
const waitsForPerson = (name: string) => /\.(choose[\w-]*|\w+Choose\w*|saveCopy|saveArchive|saveDocument)$/.test(name);

function notify() { if (listeners.size) notifyTimer ??= setTimeout(() => { notifyTimer = null; for (const listener of listeners) listener(); }, notifyDelayMs); }
function store(name: string, ms: number, failed: boolean, { id, parent, depth }: Omit<Operation, "start">) {
  const time = Date.now(), stat = stats.get(name) ?? { name, count: 0, failed: 0, totalMs: 0, minMs: ms, maxMs: ms, lastMs: ms, lastTime: time };
  stats.set(name, { name, count: stat.count + 1, failed: stat.failed + Number(failed), totalMs: stat.totalMs + ms, minMs: Math.min(stat.minMs, ms), maxMs: Math.max(stat.maxMs, ms), lastMs: ms, lastTime: time });
  if (!repeats(name)) recent = [...recent.slice(1 - recentLimit), { id, name, ms, time, failed, parent, depth }];
  notify();
}
/** The name of a request: its kinds without its values, for example library.save.bookmark for { type: "command", command: { type: "save", kind: "bookmark" } }. */
export function actionName(prefix: string, request?: unknown): string {
  if (!request || typeof request !== "object") return prefix;
  const { type, command, kind } = request as Record<string, unknown>, word = (value: unknown) => typeof value === "string" && /^[a-z][a-z-]{0,40}$/.test(value) ? `.${value}` : "";
  const name = prefix + (type === "command" ? "" : word(type)) + (type === "save" ? word(kind) : "");
  return typeof command === "string" ? name + word(command) : actionName(name, command);
}
/** Measures every method of a plugin, a host bridge or a store that answers with a promise. Listeners and methods that answer at once stay as they are. */
export function timedMethods<Methods extends object>(prefix: string, methods: Methods): Methods {
  return new Proxy({} as Methods, { get: (_empty, key) => {
    const method = Reflect.get(methods, key);
    if (typeof method !== "function" || typeof key !== "string" || /^(add|remove)\w*Listener/.test(key)) return method;
    return (...values: unknown[]) => {
      const start = performance.now(), answer = method.apply(methods, values);
      return typeof answer?.then === "function" ? timed(actionName(`${prefix}.${key}`, values[0]), () => answer, start) : answer;
    };
  } });
}
/** Measures one action. A slow one is also written to the log. */
export async function timed<Value>(name: string, run: () => Promise<Value> | Value, start = performance.now()): Promise<Value> {
  if (waitsForPerson(name)) return run();
  const operation: Operation = { id: nextId++, parent: [...active.values()].at(-1) ?? null, depth: active.size, start };
  if (!repeats(name)) active.set(operation.id, name);
  notify();
  let failed = true;
  try { const value = await run(); failed = false; return value; }
  finally {
    const ms = performance.now() - operation.start;
    active.delete(operation.id); store(name, ms, failed, operation);
    if (ms >= slowOperationMs) recordLog("warning", "performance", `Slow operation ${name}: ${Math.round(ms)} ms${failed ? ", failed" : ""}`);
  }
}
/** Adds a time that native code measured. */
export function recordTiming(name: string, ms: number) { if (Number.isFinite(ms) && ms >= 0) store(name, ms, false, { id: nextId++, parent: null, depth: 0 }); }
export function readTimings() { return { stats: [...stats.values()], recent, active: [...active.values()] }; }
export function subscribeTimings(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function resetTimings() { stats.clear(); recent = []; for (const listener of listeners) listener(); }
/** Writes to the log when the interface did not answer for 200 ms or longer, with the operations of that time. */
export function observeBlockedInterface() {
  if (typeof PerformanceObserver === "undefined" || !PerformanceObserver.supportedEntryTypes?.includes("longtask")) return;
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) if (entry.duration >= blockedMs) recordLog("warning", "performance", `Interface blocked for ${Math.round(entry.duration)} ms${active.size ? ` during ${[...new Set(active.values())].join(", ")}` : ""}`);
  }).observe({ type: "longtask" });
}