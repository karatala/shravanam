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

function notify() { if (listeners.size) notifyTimer ??= setTimeout(() => { notifyTimer = null; for (const listener of listeners) listener(); }, notifyDelayMs); }
function store(name: string, ms: number, failed: boolean, { id, parent, depth }: Omit<Operation, "start">) {
  const time = Date.now(), stat = stats.get(name) ?? { name, count: 0, failed: 0, totalMs: 0, minMs: ms, maxMs: ms, lastMs: ms, lastTime: time };
  stats.set(name, { name, count: stat.count + 1, failed: stat.failed + Number(failed), totalMs: stat.totalMs + ms, minMs: Math.min(stat.minMs, ms), maxMs: Math.max(stat.maxMs, ms), lastMs: ms, lastTime: time });
  recent = [...recent.slice(1 - recentLimit), { id, name, ms, time, failed, parent, depth }];
  notify();
}
/** Measures one action. A slow one is also written to the log. */
export async function timed<Value>(name: string, run: () => Promise<Value> | Value): Promise<Value> {
  const operation: Operation = { id: nextId++, parent: [...active.values()].at(-1) ?? null, depth: active.size, start: performance.now() };
  active.set(operation.id, name); notify();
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