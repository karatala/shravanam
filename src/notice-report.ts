import { get } from "svelte/store";
import { Capacitor } from "@capacitor/core";
import { appLog } from "./app-log";
import { requestLibrary } from "./library-client";
import { androidPlayer } from "./android-player";
import { boundedLog, formatLogReport, redactDiagnosticText, type LogEntry } from "./local-log";
import type { AppNotice } from "./notices";

export function formatNoticeReport(notice: Pick<AppNotice, "message" | "details" | "createdAt">, entries: LogEntry[], native = "", unavailable: string[] = []) {
  return redactDiagnosticText(["Shravanam diagnostic report", new Date(notice.createdAt).toISOString(), notice.details || notice.message, formatLogReport(entries), native, ...unavailable].filter(Boolean).join("\n\n"), 196608);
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
    try { native = (await boundedRead(androidPlayer.readDiagnostics())).report; }
    catch { unavailable.push("Native diagnostic report unavailable in this APK; interface history is included."); }
  }
  return formatNoticeReport(notice, boundedLog([...get(appLog), ...host].sort((first, second) => first.at - second.at)), native, unavailable);
}
