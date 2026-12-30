import { recordLog } from "./app-log";
import type { LibraryRecord } from "./data/model";
import type { LibraryCommand } from "./library";
import type { ClipboardMarker } from "./marker-clipboard";
import type { PlaybackCommand, PlaybackState } from "./playback";
import { captureRecords } from "./recording-history";
import { notifyRemoval } from "./recording-undo";
import type { SleepCommand, SleepTimelineMarker } from "./sleep";

/** What the marker actions read from the Player. The Player gives getters, so each action uses the present values. */
export type RecordingMarksHost = {
  readonly mediaId: string | null;
  /** The recording of the sleep timer history that the Player shows. */
  readonly sleepMediaId: string | null | undefined;
  readonly records: readonly LibraryRecord[] | undefined;
  readonly chapters: readonly { id: string }[];
  readonly playback: PlaybackState;
  /** Another recording is opening. */
  readonly opening: boolean;
  /** This host saves the A-B loop as a segment. */
  readonly savesSegments: boolean;
  readonly editing: boolean;
  readonly russian: boolean;
  readonly bannerSpace: number;
  libraryCommand(action: LibraryCommand, reportError?: boolean): Promise<void>;
  sleepCommand(action: SleepCommand): Promise<void>;
  command(action: PlaybackCommand): Promise<void>;
};

/** The actions with the marks of the current recording: names, paste, removal and the saved A-B segments. Create it while the component starts, because it follows the A-B loop. */
export function createRecordingMarks(host: RecordingMarksHost) {
  const text = (english: string, translation: string) => host.russian ? translation : english;
  /** Names can change in the edit mode also without sleep timer history: library bookmarks and A-B segments have names too. */
  const nameCurrentMarkers = $derived.by(() => {
    const mediaId = host.sleepMediaId, libraryMediaId = host.mediaId;
    return mediaId || libraryMediaId ? (markers: SleepTimelineMarker[], label: string) => markAction(0, () => nameMarkers(markers, label, mediaId, libraryMediaId), "name:" + (markers[0]?.id ?? "")) : undefined;
  });
  /**
   * One action of the person on the marks of the current recording becomes one step of the history of the recording (src/recording-history.ts). Sleep timer marks are not library records: the actions add their own Undo and Redo parts to the open group.
   * A removal without the pencil shows "Deleted: N · Undo" (owner choice of 2026-12-29).
   */
  let markGroup: { undo: (() => unknown)[]; redo: (() => unknown)[] } | null = null;
  async function markAction(count: number, run: () => Promise<unknown>, key = "") {
    const mediaId = host.mediaId;
    if (!mediaId) { await run(); return; }
    const group = markGroup = { undo: [] as (() => unknown)[], redo: [] as (() => unknown)[] };
    try {
      const step = await captureRecords({ mediaId, tab: "marks", key, records: () => host.records ?? [], apply: action => host.libraryCommand(action), extra: () => group.undo.length > 0,
        undo: async () => { for (const part of [...group.undo].reverse()) await part(); }, redo: async () => { for (const part of group.redo) await part(); } }, run);
      if (count && !host.editing) notifyRemoval(mediaId, step, count, host.russian, host.bannerSpace);
    } finally { if (markGroup === group) markGroup = null; }
  }
  const groupMarkers = (count: number, run: () => Promise<void>) => markAction(count, run);
  const renameCurrentChapter = $derived.by(() => {
    const mediaId = host.mediaId;
    return mediaId ? (id: string, title: string) => markAction(0, async () => { const record = host.records?.find(item => item.kind === "chapter" && item.id === id); if (record?.kind === "chapter") await host.libraryCommand({ type: "save", kind: "chapter", id, value: { ...record.value, title } }); }, "chapter:" + id) : undefined;
  });
  const pasteCurrentMarkers = $derived.by(() => {
    const mediaId = host.mediaId;
    return mediaId ? (markers: ClipboardMarker[]) => markAction(0, () => pasteMarkers(markers, mediaId)) : undefined;
  });
  const deleteCurrentMarkers = $derived.by(() => {
    const mediaId = host.sleepMediaId, libraryMediaId = host.mediaId;
    // Library bookmarks and A-B segments can be removed also when the recording has no sleep timer history.
    return mediaId || libraryMediaId ? (markers: SleepTimelineMarker[]) => deleteMarkers(markers, mediaId ?? undefined, libraryMediaId) : undefined;
  });
  /** Removes chapters of the current recording by record id. The bookmarks in them stay; the removal mark keeps Auto search from adding them again (data/removed-chapters.ts). */
  const deleteCurrentChapters = $derived.by(() => {
    const mediaId = host.mediaId;
    return mediaId ? async (ids: string[]) => { const own = new Set(host.chapters.map(chapter => chapter.id)); const targets = ids.filter(id => own.has(id)); for (let offset = 0; offset < targets.length; offset += 500) await host.libraryCommand({ type: "remove-bookmarks", ids: targets.slice(offset, offset + 500) }); } : undefined;
  });
  /** The tables keep tenths of a second, so two points are the same when their tenths are equal. */
  const samePoint = (left: number, right: number) => Math.round(left * 10) === Math.round(right * 10);
  /** The saved segment that the active A-B loop changes. A moved point changes the same record; turning the loop off keeps the record. */
  let segmentFollow: { mediaId: string; start: number; end: number } | null = null;
  let segmentSaving = false;
  /** A segment that the person removed while its loop still plays is not saved again until the loop changes. */
  let segmentRemoved: { mediaId: string; start: number; end: number } | null = null;
  let segmentError = $state("");
  $effect(() => {
    const loop = host.playback.abLoop, mediaId = host.mediaId, records = host.records;
    if (!loop || !mediaId || segmentFollow?.mediaId !== mediaId) segmentFollow = null;
    if (!loop || loop.end === undefined || !mediaId || !records || host.opening || !host.savesSegments) return;
    void saveSegment(mediaId, loop.start, loop.end, records);
  });
  /** Saves a complete A-B loop as a segment: an equal segment is not added again, and the followed one gets the new points. A point A without B is not saved. */
  async function saveSegment(mediaId: string, start: number, end: number, records: readonly LibraryRecord[]) {
    if (segmentSaving || segmentRemoved?.mediaId === mediaId && samePoint(segmentRemoved.start, start) && samePoint(segmentRemoved.end, end)) return;
    segmentRemoved = null;
    const segments = records.flatMap(record => record.kind === "segment" && record.value.mediaId === mediaId ? [record] : []), follow = segmentFollow;
    if (segments.some(record => samePoint(record.value.start, start) && samePoint(record.value.end, end))) { segmentFollow = { mediaId, start, end }; return; }
    const followed = follow ? segments.find(record => samePoint(record.value.start, follow.start) && samePoint(record.value.end, follow.end)) : undefined;
    segmentFollow = { mediaId, start, end }; segmentSaving = true; segmentError = "";
    try { await host.libraryCommand({ type: "save", kind: "segment", ...(followed ? { id: followed.id } : {}), value: { mediaId, start: Math.round(start * 10) / 10, end: Math.round(end * 10) / 10, label: followed?.value.label ?? "" } }, false); }
    catch (error) { recordLog("error", "segment.save", error); segmentFollow = follow; segmentError = text("Cannot save the A-B segment.", "Не удалось сохранить отрезок A-B."); }
    finally { segmentSaving = false; }
  }
  function retrySegment() {
    const loop = host.playback.abLoop, mediaId = host.mediaId, records = host.records;
    segmentError = "";
    if (loop?.end !== undefined && mediaId && records) void saveSegment(mediaId, loop.start, loop.end, records);
  }
  /** A press on a saved segment repeats it from its start. */
  function loopSegment(marker: SleepTimelineMarker) {
    if (!host.playback.currentId || marker.end === undefined) return;
    if (host.mediaId) segmentFollow = { mediaId: host.mediaId, start: marker.time, end: marker.end };
    void host.command({ type: "ab-loop-set", id: host.playback.currentId, start: marker.time, end: marker.end });
  }
  async function nameMarkers(markers: SleepTimelineMarker[], label: string, mediaId: string | null | undefined, libraryMediaId: string | null) {
    if (!mediaId && !libraryMediaId) return;
    const portable = (host.records ?? []).filter(record => record.kind === "bookmark" && record.value.mediaId === libraryMediaId && markers.some(marker => marker.id === `library-${record.id}` || marker.kind === "bookmark" && !marker.id.startsWith("library-") && Math.abs(marker.time - record.value.time) < 0.1));
    const timerMarkers = mediaId ? markers.filter(marker => !marker.id.startsWith("library-")) : [];
    for (const marker of timerMarkers) await host.sleepCommand({ type: "marker-name", mediaId: mediaId!, id: marker.id, label });
    // Undo puts the earlier names of the sleep timer marks back; the library records come back through the history of the recording.
    if (timerMarkers.length && markGroup) { const sleepId = mediaId!; markGroup.undo.push(async () => { for (const marker of timerMarkers) await host.sleepCommand({ type: "marker-name", mediaId: sleepId, id: marker.id, label: marker.label ?? "" }); }); markGroup.redo.push(async () => { for (const marker of timerMarkers) await host.sleepCommand({ type: "marker-name", mediaId: sleepId, id: marker.id, label }); }); }
    for (const record of portable) if (record.kind === "bookmark") await host.libraryCommand({ type: "save", kind: "bookmark", id: record.id, value: { ...record.value, label } });
    for (const record of host.records ?? []) if (record.kind === "segment" && markers.some(marker => marker.kind === "ab" && marker.id === `library-${record.id}`)) await host.libraryCommand({ type: "save", kind: "segment", id: record.id, value: { ...record.value, label } });
  }
  async function pasteMarkers(markers: ClipboardMarker[], mediaId: string) {
    if (!mediaId) return;
    const existing = (host.records ?? []).filter(record => record.kind === "bookmark" && record.value.mediaId === mediaId);
    for (const marker of markers) {
      if (existing.some(record => record.kind === "bookmark" && Math.abs(record.value.time - marker.time) < 0.1 && record.value.label === marker.label)) continue;
      await host.libraryCommand({ type: "save", kind: "bookmark", value: { mediaId, time: marker.time, label: marker.label } });
    }
  }
  async function deleteMarkers(markers: SleepTimelineMarker[], mediaId: string | undefined, libraryMediaId: string | null) {
    if (!mediaId && !libraryMediaId) return;
    const bookmarks = markers.filter(marker => marker.kind === "bookmark");
    const portable = (host.records ?? []).filter(record => record.kind === "bookmark" && record.value.mediaId === libraryMediaId && bookmarks.some(marker => marker.id === `library-${record.id}` || !marker.id.startsWith("library-") && Math.abs(marker.time - record.value.time) < 0.1 && (!record.value.label.trim() || record.value.label.trim() === marker.label?.trim())));
    const ids = markers.filter(marker => !marker.id.startsWith("library-")).map(marker => marker.id);
    if (mediaId) for (let offset = 0; offset < ids.length; offset += 500) await host.sleepCommand({ type: "markers-delete", mediaId, ids: ids.slice(offset, offset + 500) });
    // Undo gives the removed sleep timer marks back as they were (sleep command markers-restore).
    const timerMarkers = markers.filter(marker => !marker.id.startsWith("library-"));
    if (mediaId && timerMarkers.length && markGroup) {
      const sleepId = mediaId, saved = timerMarkers.map(marker => ({ ...marker }));
      markGroup.undo.push(async () => { for (let offset = 0; offset < saved.length; offset += 1000) await host.sleepCommand({ type: "markers-restore", mediaId: sleepId, markers: saved.slice(offset, offset + 1000) }); });
      markGroup.redo.push(async () => { for (let offset = 0; offset < saved.length; offset += 500) await host.sleepCommand({ type: "markers-delete", mediaId: sleepId, ids: saved.slice(offset, offset + 500).map(marker => marker.id) }); });
    }
    const segments = (host.records ?? []).filter(record => record.kind === "segment" && markers.some(marker => marker.kind === "ab" && marker.id === `library-${record.id}`)), removed = [...portable, ...segments];
    const loop = host.playback.abLoop;
    if (loop?.end !== undefined && libraryMediaId) for (const record of segments) if (record.kind === "segment" && samePoint(record.value.start, loop.start) && samePoint(record.value.end, loop.end)) segmentRemoved = { mediaId: libraryMediaId, start: loop.start, end: loop.end };
    for (let offset = 0; offset < removed.length; offset += 500) await host.libraryCommand({ type: "remove-bookmarks", ids: removed.slice(offset, offset + 500).map(record => record.id) });
  }
  return {
    get name() { return nameCurrentMarkers; }, get renameChapter() { return renameCurrentChapter; }, get paste() { return pasteCurrentMarkers; }, get remove() { return deleteCurrentMarkers; }, get removeChapters() { return deleteCurrentChapters; },
    get segmentError() { return segmentError; }, group: groupMarkers, action: markAction, retrySegment, loopSegment,
  };
}
