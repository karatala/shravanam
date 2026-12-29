import { beforeEach, expect, test } from "bun:test";
import { readTimings, recordTiming, resetTimings, timed } from "../src/timing-log";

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

test("an action inside another one names it, and old measurements leave the list", async () => {
  await timed("library.save.bookmark", () => timed("bridge.library.write", () => null));
  expect(readTimings().recent.map(entry => [entry.name, entry.parent, entry.depth])).toEqual([["bridge.library.write", "library.save.bookmark", 1], ["library.save.bookmark", null, 0]]);
  for (let idx = 0; idx < 400; idx++) recordTiming("native.library.save", idx);
  expect(readTimings().recent).toHaveLength(300);
});
