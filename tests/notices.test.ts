import { test, expect } from "bun:test";
import { get } from "svelte/store";
import { noticeQueue, notifyError, dismissNotice } from "../src/notices";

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
