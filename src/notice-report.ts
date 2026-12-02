import { get } from "svelte/store";
import { Capacitor } from "@capacitor/core";
import { appLog } from "./app-log";
import { requestLibrary } from "./library-client";
import { androidPlayer } from "./android-player";
import { backgroundWork } from "./background-client";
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
    const [transfers, details] = await Promise.allSettled([boundedRead(backgroundWork.log("read")), boundedRead(androidPlayer.readDiagnostics())]);
    if (transfers.status === "fulfilled") host = boundedLog(transfers.value.entries);
    if (details.status === "fulfilled") native = details.value.report;
  }
  return formatNoticeReport(notice, boundedLog([...get(appLog), ...host].sort((first, second) => first.at - second.at)), native, unavailable);
}
