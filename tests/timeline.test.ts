import { expect, test } from "bun:test";
import { activityHeatmap, bookmarkTimeline, combineTimeline, groupTimelinePositions, sleepPositions } from "../src/timeline";
import { timelineSeekMarkers } from "../src/timeline-marker-presentation";
import { timelineMarkerColors } from "../src/timeline-colors";
import { activityMergeSeconds, defaultActivityMergeSeconds, setActivityMergeSeconds, validActivityMergeSeconds } from "../src/timeline-preferences";
import { get } from "svelte/store";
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
test("sleep lists use the first unanswered noise once, retaining the actual stop separately", () => {
  const stop = { ...mark("stop", "sleep", 40, 300), from: 10 };
  const events = [mark("old-signal", "signal", 32, 50), mark("first", "signal", 10, 100), mark("last", "signal", 25, 200), stop, stop];
  expect(sleepPositions(events)).toEqual([{ id: "stop", time: 10, pausedAt: 40, createdAt: 300 }]);
  expect(sleepPositions(events.filter(event => event.kind !== "sleep"), { mediaId: "book", time: 10, pausedAt: null })).toEqual([]);
  expect(sleepPositions([mark("legacy-stop", "sleep", 40, 300)], { mediaId: "book", time: 10, pausedAt: 40 })[0].time).toBe(10);
});

test("position cards group repeated events while retaining their IDs and protected bookmark names", () => {
  const repeated = [mark("pause-1", "pause", 30, 100), mark("pause-2", "pause", 30, 200), mark("rewind", "rewind", 30, 300)];
  const groups = groupTimelinePositions(repeated);
  expect(groups).toHaveLength(2);
  expect(groups.find(group => group.marker.kind === "pause")!.entries.map(entry => entry.id)).toEqual(["pause-1", "pause-2"]);
  const combined = combineTimeline([mark("native", "bookmark", 10)], [mark("unnamed", "bookmark", 10), { ...mark("library", "bookmark", 10), label: "Important" }]);
  expect(combined).toHaveLength(1);
  expect(combined[0].label).toBe("Important");
});

test("bookmark cards merge nearby duplicates within a bounded window without joining different names", () => {
  const marks = [mark("first", "bookmark", 50, 100), mark("near", "bookmark", 54, 200), mark("next", "bookmark", 58, 300), { ...mark("named", "bookmark", 52, 400), label: "Important" }, { ...mark("other-name", "bookmark", 52, 500), label: "Different" }];
  const before = JSON.stringify(marks), groups = groupTimelinePositions(marks);
  expect(groups).toHaveLength(4);
  expect(groups.find(group => group.marker.id === "first")?.entries.map(entry => entry.id)).toEqual(["first", "near"]);
  expect(groupTimelinePositions(marks, 2)).toHaveLength(5);
  expect(groupTimelinePositions(marks, 60).find(group => group.marker.id === "first")?.entries).toHaveLength(3);
  expect(JSON.stringify(marks)).toBe(before);
});

test("native bookmark projection keeps separate named bookmarks at the same source position", () => {
  const marks = combineTimeline([mark("native", "bookmark", 10)], [{ ...mark("first", "bookmark", 10), label: "First" }, { ...mark("second", "bookmark", 10), label: "Second" }, mark("empty-copy", "bookmark", 10)]);
  expect(marks.map(marker => marker.label)).toEqual(["First", "Second"]);
});

test("pause and rewind remain statistical events instead of editable bookmark cards", () => {
  const marks = [{ ...mark("pause", "pause", 52), label: "Old pause name" }, mark("rewind", "rewind", 53), mark("signal", "signal", 54), mark("sleep", "sleep", 55), { ...mark("bookmark", "bookmark", 52), label: "Real bookmark" }];
  const before = JSON.stringify(marks);
  expect(bookmarkTimeline(marks).map(marker => marker.id)).toEqual(["bookmark"]);
  const bins = activityHeatmap(marks, 100);
  expect(bins.reduce((total, bin) => total + bin.count, 0)).toBe(4);
  expect(bins.flatMap(bin => bin.labels)).toContain("Old pause name");
  expect(bins.some(bin => bin.kinds.bookmark)).toBe(false);
  expect(JSON.stringify(marks)).toBe(before);
});

test("seek popup markers preserve nearby distinctions, labels, icons and cue ranges", () => {
  const points = [
    { id: "cue", kind: "subtitle", time: 22, end: 70, label: " Transcription " },
    { id: "point", kind: "bookmark", time: 21.3 },
    { id: "point", kind: "chapter", time: 21, end: 75, label: "Part one" },
    { id: "outside", kind: "rewind", time: 90 },
  ] as const;
  const result = timelineSeekMarkers(points, 60, true);
  expect(result.map(point => point.id)).toEqual(["chapter:point", "bookmark:point", "subtitle:cue"]);
  expect(result.map(point => [point.color, point.label, point.end])).toEqual([
    [timelineMarkerColors.chapter, "Part one", undefined],
    [timelineMarkerColors.bookmark, "Закладка", undefined],
    [timelineMarkerColors.subtitle, "Transcription", 60],
  ]);
  expect(new Set(result.map(point => point.icon)).size).toBe(3);
  expect(timelineSeekMarkers(points, 0, true)).toEqual([]);
});

test("activity density is bounded for long recordings and keeps counts, filter input and endpoints", () => {
  const marks = Array.from({ length: 1000 }, (_, idx) => mark(`pause-${idx}`, "pause", idx * 10));
  marks.push(mark("rewind", "rewind", 500), mark("end", "pause", 10000), mark("outside", "pause", 10001), marks[0]);
  const bins = activityHeatmap(marks, 10000);
  expect(bins.length).toBeLessThanOrEqual(160);
  expect(bins.reduce((total, bin) => total + bin.count, 0)).toBe(1002);
  expect(bins.at(-1)?.end).toBe(10000);
  expect(bins.every(bin => bin.start >= 0 && bin.end <= 10000 && bin.end > bin.start && bin.intensity > 0 && bin.intensity <= 1)).toBe(true);
  expect(activityHeatmap(marks.filter(marker => marker.kind === "rewind"), 10000).reduce((total, bin) => total + bin.count, 0)).toBe(1);
  expect(activityHeatmap(marks, 0)).toEqual([]);
  expect(activityHeatmap(marks, NaN)).toEqual([]);
});

test("the same merge preference controls short-file density resolution and rejects invalid settings", () => {
  const marks = [mark("first", "pause", 11), mark("second", "pause", 14)];
  expect(activityHeatmap(marks, 60, 5)).toHaveLength(1);
  expect(activityHeatmap(marks, 60, 2)).toHaveLength(2);
  expect(activityHeatmap(marks, 60, 0)).toEqual(activityHeatmap(marks, 60, 5));
  expect(defaultActivityMergeSeconds).toBe(5);
  for (const value of [0, 61, -1, NaN, Infinity, 1.5, "5", null]) expect(validActivityMergeSeconds(value)).toBe(false);
  const previous = get(activityMergeSeconds);
  try { setActivityMergeSeconds(8); expect(get(activityMergeSeconds)).toBe(8); setActivityMergeSeconds(0); expect(get(activityMergeSeconds)).toBe(8); }
  finally { setActivityMergeSeconds(previous); }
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
