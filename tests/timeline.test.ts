import { expect, test } from "bun:test";
import { combineTimeline, resumeMarkers } from "../src/timeline";
import { collectPlayback, newAndroidRecords } from "../src/data/android-records";
import { defaultSettings } from "../src/data/model";
import type { SleepTimelineMarker } from "../src/sleep";
const mark = (id: string, kind: SleepTimelineMarker["kind"], time: number, createdAt = time): SleepTimelineMarker => ({ id, kind, time, createdAt });

test("timeline retains every pause and rewind, combines portable bookmarks, and orders by source time", () => {
  const events = [mark("pause-1", "pause", 30), mark("rewind-1", "rewind", 35), mark("pause-2", "pause", 30, 40), mark("native-bookmark", "bookmark", 10)];
  const bookmarks = [mark("imported-copy", "bookmark", 10), mark("library-bookmark", "bookmark", 5)];
  expect(combineTimeline(events, bookmarks).map(item => item.id)).toEqual(["library-bookmark", "native-bookmark", "pause-1", "pause-2", "rewind-1"]);
  expect(combineTimeline(events, []).filter(item => item.kind === "pause")).toHaveLength(2);
});
test("resume suggestions include the start, latest unanswered signal and stop of the latest sleep cycle", () => {
  const events = [mark("old-signal", "signal", 32, 50), mark("first", "signal", 10, 100), mark("last", "signal", 25, 200), mark("stop", "sleep", 40, 300)];
  expect(resumeMarkers(events, { mediaId: "book", time: 10, pausedAt: 40 }).map(item => item.time)).toEqual([10, 25, 40]);
  expect(resumeMarkers(events, { mediaId: "book", time: 10, pausedAt: null })).toEqual([]);
});
test("notification bookmarks project once into the portable Android library while the service keeps its event", async () => {
  const store = newAndroidRecords();
  const file = { id: "f".repeat(64), name: "Book", kind: "audio" as const, position: 15, duration: 900, completed: false };
  const bookmark = { file, marker: mark("mark-1", "bookmark", 15, 100) };
  const facts = { files: [file], history: [], currentId: file.id, settings: defaultSettings, bookmarks: [bookmark] };
  await collectPlayback(store, facts, 100);
  await collectPlayback(store, facts, 200);
  const bookmarks = store.library.records.filter(record => record.kind === "bookmark");
  expect(bookmarks).toHaveLength(1);
  expect(bookmarks[0].value).toMatchObject({ time: 15, mediaId: store.bindings[file.id].mediaId });
});
