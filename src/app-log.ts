import { writable } from "svelte/store";
import { appendLog, boundedLog, diagnosticErrorLines, type LogLevel } from "./local-log";
const key = "shravanam-local-log-v1";
function savedLog() { try { const contents = localStorage.getItem(key) ?? "[]"; return contents.length <= 98304 ? boundedLog(JSON.parse(contents)) : []; } catch { return []; } }
export const appLog = writable(savedLog());
export function recordLog(level: LogLevel, event: string, message: unknown) {
  appLog.update(entries => { const next = appendLog(entries, level, event, message instanceof Error ? message.message : message, "interface"); try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* The bounded memory log stays available. */ } return next; });
}
export function clearAppLog() { appLog.set([]); try { localStorage.setItem(key, "[]"); } catch { /* Memory clear remains available. */ } }
export function recordException(event: string, problem: unknown) { for (const detail of diagnosticErrorLines(problem)) recordLog("error", event, detail); }
