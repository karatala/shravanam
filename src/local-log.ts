export type LogLevel = "info" | "warning" | "error";
export type LogEntry = { id: number; at: number; firstAt: number; level: LogLevel; event: string; message: string; repeats: number; source: "interface" | "host" };
export const logLimits = { entries: 200, bytes: 98304, message: 512, repeatWindow: 30000 } as const;
export function redactLog(input: unknown) {
  return String(input ?? "").slice(0, 16384)
    .replace(/\b(?:Bearer|Basic)\s+[^\s,;}]+/gi, "[credential]")
    .replace(/^(\s*(?:authorization|proxy-authorization|cookies?|set-cookie)\s*:)[^\r\n]*/gim, "$1 [hidden]")
    .replace(/(["']?(?:authorization|cookies?|set-cookie|password|passwd|secret|token|api[-_]?key|signature|credential|x-amz-signature|x-goog-signature)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi, "$1[hidden]")
    .replace(/\b(?:https?|file|content):\/\/[^\s"'<>]+/gi, "[address]")
    .replace(/(?:[A-Za-z]:[\\/]|\\\\)[^\r\n"'<>]+/g, "[path]")
    .replace(/(^|[\s("'=])\/(?!\s)[^\s"'<>]+/g, "$1[path]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[account]")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ").trim().slice(0, logLimits.message);
}
export function boundedLog(input: unknown): LogEntry[] {
  if (!Array.isArray(input)) return [];
  const entries = input.slice(-logLimits.entries).flatMap(entry => {
    if (!entry || !Number.isSafeInteger(entry.id) || entry.id < 1 || entry.id > 1000000000 || !Number.isFinite(entry.at) || !Number.isFinite(entry.firstAt) || !["info", "warning", "error"].includes(entry.level) || !["interface", "host"].includes(entry.source) || typeof entry.event !== "string" || typeof entry.message !== "string") return [];
    return [{ id: entry.id, at: Math.max(0, Math.min(8640000000000000, entry.at)), firstAt: Math.max(0, Math.min(8640000000000000, entry.firstAt)), level: entry.level, source: entry.source, event: entry.event.replace(/[^a-z0-9_.-]/gi, "").slice(0, 64), message: redactLog(entry.message), repeats: Number.isSafeInteger(entry.repeats) ? Math.max(1, Math.min(9999, entry.repeats)) : 1 } as LogEntry];
  });
  while (entries.length && new TextEncoder().encode(JSON.stringify(entries)).byteLength > logLimits.bytes) entries.shift();
  return entries;
}
export function appendLog(entries: LogEntry[], level: LogLevel, event: string, message: unknown, source: LogEntry["source"], now = Date.now()) {
  const clean = redactLog(message); if (!clean) return entries;
  const previous = entries.at(-1), code = event.replace(/[^a-z0-9_.-]/gi, "").slice(0, 64);
  if (previous && previous.level === level && previous.source === source && previous.event === code && previous.message === clean && now >= previous.at && now - previous.at <= logLimits.repeatWindow) return boundedLog([...entries.slice(0, -1), { ...previous, at: now, repeats: previous.repeats + 1 }]);
  return boundedLog([...entries, {id: (previous?.id ?? 0) % 1000000000 + 1, at: now, firstAt: now, level, event: code, message: clean, source, repeats: 1}]);
}
export function createSessionLog(source: LogEntry["source"]) {
  let entries: LogEntry[] = [];
  return { add(level: LogLevel, event: string, message: unknown) { entries = appendLog(entries, level, event, message, source); }, read: () => structuredClone(entries), clear() { entries = []; } };
}
