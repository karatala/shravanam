import { test, expect } from "bun:test";
import { get } from "svelte/store";
import { noticeQueue, notifyError, dismissNotice, dismissNoticeOwner, runNoticeAction, updateNoticeAction, noticeSummary } from "../src/notices";

test("a modal keeps its error accessible when the same error also reaches the global presenter", () => {
  noticeQueue.set([]);
  notifyError("Save failed");
  notifyError("Save failed", 12);
  notifyError("Save failed");
  const notices = get(noticeQueue);
  expect(notices).toHaveLength(1);
  expect(notices[0].ownerId).toBe(12);
  notifyError("Background request failed");
  expect(get(noticeQueue).find(notice => notice.ownerId === 12)?.message).toBe("Save failed");
  dismissNotice(notices[0].id);
  expect(get(noticeQueue).some(notice => notice.message === "Save failed")).toBe(false);
  noticeQueue.set([]);
});

test("resolving or leaving an operation removes only its own notice", () => {
  noticeQueue.set([]);
  notifyError("Audio failed", 20);
  notifyError("Folder save failed", 21);
  dismissNoticeOwner(20);
  expect(get(noticeQueue).map(notice => notice.message)).toEqual(["Folder save failed"]);
  dismissNoticeOwner(20);
  expect(get(noticeQueue)).toHaveLength(1);
  dismissNoticeOwner(21);
  expect(get(noticeQueue)).toHaveLength(0);
});

test("operation-owned recovery stays visible until its failure state clears", async () => {
  noticeQueue.set([]);
  notifyError("Cannot save.", 52, {label: "Retry", dismissOnSuccess: false, run: () => {}});
  await runNoticeAction(get(noticeQueue)[0]);
  expect(get(noticeQueue)).toHaveLength(1);
  expect(get(noticeQueue)[0].busy).toBe(false);
  dismissNoticeOwner(52);
  expect(get(noticeQueue)).toHaveLength(0);
});

test("notice actions run once, retain failed operations and do not dismiss replacement errors", async () => {
  noticeQueue.set([]);
  let finish!: () => void, attempts = 0;
  const action = {label: "Retry", run: () => { attempts++; return new Promise<void>(resolve => finish = resolve); }};
  notifyError("Cannot save.", 50, action);
  const original = get(noticeQueue)[0];
  const pending = runNoticeAction(original);
  await runNoticeAction(original);
  expect(attempts).toBe(1);
  expect(get(noticeQueue)[0].busy).toBe(true);
  notifyError("Still cannot save.", 50, action);
  finish(); await pending;
  expect(get(noticeQueue).map(notice => notice.message)).toEqual(["Still cannot save."]);
  noticeQueue.set([]);
  notifyError("Cannot save.", 51, {label: "Retry", run: async () => { throw new Error("offline"); }});
  await expect(runNoticeAction(get(noticeQueue)[0])).rejects.toThrow("offline");
  expect(get(noticeQueue)[0].busy).toBe(false);
  dismissNotice(get(noticeQueue)[0].id);
  updateNoticeAction(51, action);
  expect(get(noticeQueue)).toHaveLength(0);
});

test("notice summaries keep the problem without navigation instructions", () => {
  expect(noticeSummary("Cannot load subtitles or cover. Open Editor and retry.")).toBe("Cannot load subtitles or cover.");
  expect(noticeSummary("Не удалось сохранить текст. Откройте редактор.")).toBe("Не удалось сохранить текст.");
  expect(noticeSummary("Cannot find whisper.cpp at this path.")).toBe("Cannot find whisper.cpp at this path.");
});
