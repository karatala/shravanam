import { get } from "svelte/store";
import { Capacitor } from "@capacitor/core";
import { appLog } from "./app-log";
import { requestLibrary } from "./library-client";
import { androidPlayer } from "./android-player";
import { backgroundWork } from "./background-client";
import { boundedLog, formatLogReport, redactDiagnosticText, type LogEntry } from "./local-log";
import type { AppNotice } from "./notices";

/** A copied report keeps only what is near the error: log entries of the 10 minutes before it (and 1 minute after), at most 40, and a shortened native report. Settings Log still shows the full history. */
export const noticeReportLimits = { before: 10 * 60 * 1000, after: 60 * 1000, entries: 40, native: 16384, nativeHead: 4096, total: 65536 } as const;
export function noticeLogEntries(entries: LogEntry[], createdAt: number) {
  return entries.filter(entry => entry.at >= createdAt - noticeReportLimits.before && entry.firstAt <= createdAt + noticeReportLimits.after).slice(-noticeReportLimits.entries);
}
/** The start of the native report names the versions; its end holds the newest events. */
function shortNative(report: string) {
  if (report.length <= noticeReportLimits.native) return report;
  return `${report.slice(0, noticeReportLimits.nativeHead)}\n[...]\n${report.slice(report.length - (noticeReportLimits.native - noticeReportLimits.nativeHead))}`;
}
export function formatNoticeReport(notice: Pick<AppNotice, "message" | "details" | "createdAt">, entries: LogEntry[], native = "", unavailable: string[] = []) {
  return redactDiagnosticText(["Shravanam diagnostic report", new Date(notice.createdAt).toISOString(), notice.details || notice.message, formatLogReport(noticeLogEntries(entries, notice.createdAt)), shortNative(native), ...unavailable].filter(Boolean).join("\n\n"), noticeReportLimits.total);
}
async function boundedRead<Value>(operation: Promise<Value>): Promise<Value> {
  let timer: ReturnType<typeof setTimeout>;
  try { return await Promise.race([operation, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Diagnostic read timed out")), 3000); })]); }
  finally { clearTimeout(timer!); }
}
export async function collectNoticeReport(notice: AppNotice) {
  let host: LogEntry[] = [], native = "";
  const unavailable: string[] = [];
  if (window.shravanamDesktopHost || window.shravanamBunHost) {
    try { host = boundedLog((await boundedRead(requestLibrary({ type: "log", command: "read" }))).entries); }
    catch { unavailable.push("Host log unavailable; interface history is included."); }
  }
  if (Capacitor.getPlatform() === "android") {
    const [transfers, details] = await Promise.allSettled([boundedRead(backgroundWork.log("read")), boundedRead(androidPlayer.readDiagnostics())]);
    if (transfers.status === "fulfilled") host = boundedLog(transfers.value.entries);
    if (details.status === "fulfilled") native = details.value.report;
  }
  return formatNoticeReport(notice, boundedLog([...get(appLog), ...host].sort((first, second) => first.at - second.at)), native, unavailable);
}
