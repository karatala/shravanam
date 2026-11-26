import { expect, test } from "bun:test";
import { EditorAutosave, type AutosaveState } from "../src/editor-autosave";
import { parseSubtitles } from "../src/timed-text";

test("coalesces each field while retaining captured recording targets", async () => {
  const writes: string[] = [];
  const queue = new EditorAutosave(() => {}, 60000);
  queue.schedule("a:title", async () => { writes.push("old a"); });
  queue.schedule("a:title", async () => { writes.push("new a"); });
  queue.schedule("b:title", async () => { writes.push("b"); });
  await queue.finish();
  expect(writes).toEqual(["new a", "b"]);
});
test("new edits wait for the in-flight write and are not cleared by its completion", async () => {
  const writes: string[] = [];
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  const queue = new EditorAutosave(() => {}, 60000);
  queue.schedule("a", async () => { writes.push("old start"); await blocked; writes.push("old end"); });
  const first = queue.flush();
  queue.schedule("a", async () => { writes.push("new"); });
  queue.schedule("b", async () => { writes.push("other recording"); });
  release(); await first; await queue.finish();
  expect(writes).toEqual(["old start", "old end", "new", "other recording"]);
});
test("failed edits remain retryable while other records still save", async () => {
  let state!: AutosaveState, offline = true, saved = 0;
  const queue = new EditorAutosave(next => { state = next; }, 60000);
  queue.schedule("a", async () => { if (offline) throw new Error("offline"); saved++; });
  queue.schedule("b", async () => { saved++; });
  await queue.finish(); expect(saved).toBe(1); expect(state.pending).toBe(1); expect(state.error).toBeInstanceOf(Error);
  offline = false; await queue.retry(); expect(saved).toBe(2); expect(state.pending).toBe(0);
});
test("invalid subtitle drafts never reach storage and a corrected draft can replace them", async () => {
  let stored = "original", state!: AutosaveState;
  const queue = new EditorAutosave(next => { state = next; }, 60000);
  queue.schedule("subtitles", async () => { parseSubtitles("unfinished"); stored = "invalid"; });
  await queue.finish(); expect(stored).toBe("original"); expect(state.pending).toBe(1);
  const valid = "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nText\n";
  queue.schedule("subtitles", async () => { parseSubtitles(valid); stored = valid; });
  await queue.finish(); expect(stored).toBe(valid); expect(state.error).toBeNull();
});
