import { expect, test } from "bun:test";
import { get } from "svelte/store";
import { diagnosticErrorLines, createSessionLog } from "../src/local-log";
import { formatNoticeReport } from "../src/notice-report";
import { notifyUndo, runUndoAction, undoNotice } from "../src/notices";

test("copied diagnostics retain the full notice and cause codes while removing secrets", () => {
  const cause = Object.assign(new Error("Access denied C:\\Users\\nick\\private\\library.json password=secret"), { code: "EACCES" });
  const error = Object.assign(new Error("Cannot write"), { code: "storage", cause });
  const log = createSessionLog("host");
  for (const line of diagnosticErrorLines(error)) log.add("error", "library.save", line);
  const native = "Native report\n" + "Additional diagnostic context.\n".repeat(40) + "https://server.invalid/private?token=hidden";
  const report = formatNoticeReport({message:"Cannot save.", details:"Cannot save. Full original operation details.", createdAt:1000}, log.read(), native);
  expect(report).toContain("Full original operation details");
  expect(report).toContain("storage"); expect(report).toContain("EACCES");
  expect(report).toContain("Additional diagnostic context."); expect(report.length).toBeGreaterThan(1000);
  expect(report).not.toContain("secret"); expect(report).not.toContain("private"); expect(report).not.toContain("server.invalid");
  const quoted = formatNoticeReport({message:"Cannot save.", details:'File "/Users/private person/book.mp3" unavailable', createdAt:1000}, []);
  expect(quoted).not.toContain("private person"); expect(quoted).not.toContain("book.mp3");
  (cause as Error & {cause?:unknown}).cause = error;
  expect(diagnosticErrorLines(error)).toHaveLength(2);
});

test("an older Undo runs once and cannot dismiss a newer removal", async () => {
  undoNotice.set(null);
  let finish!: () => void, calls = 0;
  notifyUndo({ownerId:8,message:"First",label:"Undo",bottomOffset:0,dismiss() {},run:() => { calls++; return new Promise<void>(resolve => finish = resolve); }});
  const first = get(undoNotice)!;
  const pending = runUndoAction(first); await runUndoAction(first);
  expect(calls).toBe(1);
  notifyUndo({ownerId:8,message:"Second",label:"Undo",bottomOffset:0,dismiss() {},async run() {}});
  finish(); await pending;
  expect(get(undoNotice)?.message).toBe("Second");
  await runUndoAction(get(undoNotice)!); expect(get(undoNotice)).toBe(null);
});
