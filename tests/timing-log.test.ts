import { beforeEach, expect, test } from "bun:test";
import { actionName, readTimings, recordTiming, resetTimings, timed, timedMethods } from "../src/timing-log";

beforeEach(resetTimings);

test("actions of one name share a line with count, shortest, longest and failed", async () => {
  expect(await timed("library.save.bookmark", () => 5)).toBe(5);
  await expect(timed("library.save.bookmark", async () => { throw new Error("private title"); })).rejects.toThrow("private title");
  recordTiming("native.library.save", 40); recordTiming("native.library.save", 10); recordTiming("native.library.save", Number.NaN);
  const { stats, recent, active } = readTimings();
  expect(stats.map(stat => [stat.name, stat.count, stat.failed])).toEqual([["library.save.bookmark", 2, 1], ["native.library.save", 2, 0]]);
  expect(stats[1]).toMatchObject({ minMs: 10, maxMs: 40, lastMs: 10, totalMs: 50 });
  expect(recent).toHaveLength(4); expect(active).toEqual([]); expect(JSON.stringify(readTimings())).not.toContain("private title");
});

test("a request gives its kinds and never its values", () => {
  expect(actionName("library", { type: "command", command: { type: "save", kind: "note", value: { text: "Private" } } })).toBe("library.save.note");
  expect(actionName("library", { type: "feeds", command: { type: "refresh", sourceId: "x" } })).toBe("library.feeds.refresh");
  expect(actionName("library", { type: "log", command: "read" })).toBe("library.log.read"); expect(actionName("android.read", { type: "https://example.com/Private", name: "Private" })).toBe("android.read"); expect(actionName("android.saveNow")).toBe("android.saveNow");
});

test("every method of a plugin is measured, except listeners, answers without waiting and windows that wait for the person", async () => {
  const plugin = { calls: 0, async downloadCommand(_options: { command: { type: string } }) { this.calls++; return 7; }, async getPlaybackState() { return 1; }, async chooseMedia() { return 2; }, async addListener() { return 3; }, size() { return 4; }, async broken() { throw new Error("no"); } }, measured = timedMethods("android", plugin);
  expect(await measured.downloadCommand({ command: { type: "remove" } })).toBe(7); expect(plugin.calls).toBe(1);
  await measured.getPlaybackState(); await measured.chooseMedia(); await measured.addListener(); expect(measured.size()).toBe(4); await expect(measured.broken()).rejects.toThrow("no");
  expect(readTimings().stats.map(stat => [stat.name, stat.failed])).toEqual([["android.downloadCommand.remove", 0], ["android.getPlaybackState", 0], ["android.broken", 1]]);
  expect(readTimings().recent.map(entry => entry.name)).toEqual(["android.downloadCommand.remove", "android.broken"]);
});

test("an action inside another one names it, and old measurements leave the list", async () => {
  await timed("library.save.bookmark", () => timed("bridge.library.write", () => null));
  expect(readTimings().recent.map(entry => [entry.name, entry.parent, entry.depth])).toEqual([["bridge.library.write", "library.save.bookmark", 1], ["library.save.bookmark", null, 0]]);
  for (let idx = 0; idx < 400; idx++) recordTiming("native.library.save", idx);
  expect(readTimings().recent).toHaveLength(300);
});
