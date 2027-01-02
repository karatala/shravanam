<script lang="ts">
  import { localization } from "./localization";
  import { registerApplicationWriter } from "./application-writes";
  import ErrorNotice from "./ErrorNotice.svelte";
  import UiContextMenu from "@karatala/ui-rachana/UiContextMenu.svelte";
  import { markerClipboardText, type ClipboardMarker } from "./marker-clipboard";
  import { onDestroy, tick, untrack, type Snippet } from "svelte";
  import { iconPaths } from "./icon-paths";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiMiniPopup from "@karatala/ui-rachana/UiMiniPopup.svelte";
  import UiSwipeAction from "@karatala/ui-rachana/UiSwipeAction.svelte";
  import Icon from "./Icon.svelte";
  import type { SleepMarker, SleepTimelineMarker } from "./sleep";
  import { formatTime } from "./playback";
  import type { AbLoop } from "./playback-modes";
  import type { SavedShare } from "./recording-transfer";
  import { combineTimeline, groupTimelinePositions, markerName, sleepPositions } from "./timeline";
  import { activityMergeSeconds } from "./timeline-preferences";
  import { stripKind } from "./timeline-strip";
  import TimelineStrip from "./TimelineStrip.svelte";
  import MarkerRow from "./MarkerRow.svelte";
  import { timelineMarkerColors } from "./timeline-colors";
  import { timelineMarkerIcons as markerIcons, timelineSeekMarkers } from "./timeline-marker-presentation";
  import UiFilterSegments from "@karatala/ui/UiFilterSegments.svelte";
  import { markerListEntries, runIconLimit } from "./marker-list-rows";
  import { expand, rowIn, rowOut } from "./expand-motion";
  import { strokeChecked, strokeRange, type StrokeRow } from "./marker-stroke";
  import { EditorAutosave, type AutosaveState } from "./editor-autosave";

  let { time, previewing = false, duration, navigationDisabled, paused, timeline = [], bookmarks = [], sleepMarker, chapters = [], saved = [], returnPoints = [], abLoop = null, header, footer, listOnly = false, stickyTop, compact = false, compactStrip = false, kinds, onkinds, editMode = false, selection = $bindable(null), listTools, dockHeight = $bindable(0), listOffset = 0, onseek, onresume, onname, ondelete, ondeletechapters, onchaptername, ongroup, onpaste, onloop }: {
    time: number; previewing?: boolean; duration: number; navigationDisabled: boolean; paused: boolean;
    chapters?: {id: string; time: number; end: number; title: string}[]; returnPoints?: readonly number[]; abLoop?: AbLoop | null;
    /** The parts of the recording that the device already has. */
    saved?: readonly SavedShare[];
    header?: Snippet; stickyTop: number; compact?: boolean;
    /** Only the markers list, without the player block: the Markers tab of the recording page, which uses the same list (owner choice of 2026-12-29). */
    listOnly?: boolean;
    /** The wide Player puts its control capsules under the timeline. */
    footer?: Snippet;
    /** The compact phone player (Player.svelte compactDock): a thinner strip without the time row; the Player shows the times beside its title. */
    compactStrip?: boolean;
    /** The kinds that the list shows first, for the Chapters and Bookmarks tabs of the Player details; the filter can still change them. */
    kinds?: (SleepTimelineMarker["kind"] | "chapter")[];
    /** The kinds that the person chose in the filter (every kind when the filter shows all). */
    onkinds?: (kinds: string[]) => void;
    /** The edit mode of the details (the pencil): a press on a name renames it, chapters too; without it a press on a name goes to the place. */
    editMode?: boolean;
    /** The selection of markers, or null outside the selection: the Player shows its bar in place of the details tabs. */
    selection?: { count: number; removable: boolean } | null;
    /** The edit row (Chapter, Auto search, Paste, Undo and Redo): in the edit mode it stands in place of the Select check and the filter, never beside them. */
    listTools?: Snippet;
    /** The height of the sticky player block, for the sticky details tabs under it. */
    dockHeight?: number;
    /** Room for the sticky details tabs between the player block and the list tools. */
    listOffset?: number;
    timeline?: SleepTimelineMarker[]; bookmarks?: SleepTimelineMarker[]; sleepMarker?: SleepMarker | null;
    onseek: (time: number) => void; onresume: (time: number) => void;
    /** A press on a saved A-B segment: go to its start and repeat it. */
    onloop?: (marker: SleepTimelineMarker) => void;
    onpaste?: (markers: ClipboardMarker[]) => Promise<void>;
    onname?: (markers: SleepTimelineMarker[], label: string) => Promise<void>; ondelete?: (markers: SleepTimelineMarker[]) => Promise<void>;
    /** Removes chapter records by id; with it the chapters get check boxes in selection mode (owner note of 2026-12-29). */
    ondeletechapters?: (ids: string[]) => Promise<void>;
    /** Saves a new chapter title; with it chapter names can be changed in the edit mode. */
    onchaptername?: (id: string, title: string) => Promise<void>;
    /** Runs one removal as one step of the history of the recording; count is the number of removed rows for the "Deleted: N" notice. */
    ongroup?: (count: number, run: () => Promise<void>) => Promise<void>;
  } = $props();
  const grouped = (count: number, run: () => Promise<void>) => ongroup ? ongroup(count, run) : run();
  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  type MarkerFilter = SleepTimelineMarker["kind"] | "chapter";
  /**
   * Filter order: bookmark, A-B segment and chapter first, then sleep, then pause and rewind.
   * The Sleep segment shows both sleep kinds with one moon icon (owner decision of 2026-12-28): probable sleep rows (the signals of a sequence that ended with sleep) and the sleep stop row at the place of the pause.
   */
  const filterOrder: MarkerFilter[] = ["bookmark", "ab", "chapter", "sleep", "pause", "rewind"];
  /** The chosen kinds; an empty choice shows every kind. */
  let chosen = $state<MarkerFilter[]>([]);
  const filters = $derived(chosen.length ? chosen : filterOrder);
  $effect(() => { const preset = kinds; untrack(() => { chosen = preset && preset.length < filterOrder.length ? [...preset] : []; }); });
  const visibleReturnPoints = $derived(duration > 0 ? returnPoints.filter(point => point <= duration) : []);
  const chapterStartTolerance = 1;
  const visibleChapters = $derived(filters.includes("chapter") ? chapters.filter(chapter => chapter.time >= 0 && (duration <= 0 || chapter.time <= duration)) : []);
  const chapterNow = $derived(chapters.filter(chapter => chapter.time - chapterStartTolerance <= time && time < chapter.end).at(-1)?.title ?? "");
  const chapterTicks = $derived(visibleChapters.map(chapter => ({id:chapter.id, time:chapter.time, kind:"chapter" as const})));
  let drafts = $state<Record<string, string>>({});
  let checked = $state<string[]>([]);
  let selecting = $state(false);
  let markerMenu: { openFromTrigger: (trigger: HTMLElement, keyboard: boolean) => boolean };
  let pendingDelete = $state<SleepTimelineMarker[]>([]);
  /** Checked chapters, by chapter id, and the chapters of the open removal question. */
  let checkedChapters = $state<string[]>([]), pendingChapters = $state<string[]>([]);
  const chapterSelecting = $derived(selecting && !!ondeletechapters);
  let busy = $state(false);
  let failure = $state("");
  let autosaveState = $state<AutosaveState>({ pending: 0, saving: false, error: null });
  const autosave = new EditorAutosave(state => { autosaveState = state; });
  export async function flushNames() { await autosave.finish(); if (autosaveState.error) throw autosaveState.error; }
  onDestroy(registerApplicationWriter(async () => { await flushNames(); if (busy) throw new Error(text("Wait for the marker action before continuing.", "Дождитесь завершения действия с маркерами перед продолжением.")); }));
  onDestroy(() => { void autosave.finish(); });
 const allMarks = $derived(combineTimeline(timeline, bookmarks));
  const shown = (kind: SleepTimelineMarker["kind"]) => filters.includes(kind) || kind === "signal" && filters.includes("sleep");
  const marks = $derived(allMarks.filter(mark => shown(mark.kind)));
  const groups = $derived(groupTimelinePositions(marks, $activityMergeSeconds));
  /** All markers in one list in time order. A sleep stop row stands at the place of the pause; the probable sleep rows show where the signals began. */
  const sleepStarts = $derived(new Map(sleepPositions(timeline, sleepMarker).map(position => [position.id, position])));
  const listTime = (marker: SleepTimelineMarker) => marker.time;
  const timeOrder = $derived([...groups].sort((first, second) => listTime(first.marker) - listTime(second.marker) || first.marker.createdAt - second.marker.createdAt));
  /** Chapters and markers share one list in time order; a chapter goes before a marker at the same time. A note has no time (2026-12-28), so it is not a row here. */
  const listRows = $derived([...visibleChapters.map((chapter, idx) => ({ kind: "chapter" as const, key: "chapter:" + chapter.id, time: chapter.time, chapter, idx })), ...timeOrder.map(group => ({ kind: "marker" as const, key: group.marker.id, time: listTime(group.marker), group }))].sort((first, second) => first.time - second.time || (first.kind === second.kind ? 0 : first.kind === "chapter" ? -1 : second.kind === "chapter" ? 1 : 0)));
  /** Each filter segment shows the colored icon of its kind and the number of its rows. */
  const filterOptions = $derived(filterOrder.map(kind => {
    const label = kind === "chapter" ? text("Chapters", "Главы") : kind === "ab" ? text("A-B segments", "Отрезки A-B") : kind === "sleep" ? text("Sleep", "Сон") : markerName(kind, russian);
    const count = kind === "chapter" ? chapters.length : allMarks.filter(mark => mark.kind === kind || kind === "sleep" && mark.kind === "signal").length;
    return { value: kind, label: `${label}: ${count}`, path: iconPaths[kind === "chapter" ? "chapter" : markerIcons[kind]], color: timelineMarkerColors[kind] };
  }));
  /** Pauses and rewinds have no text; when they follow each other they collapse into one row. They stay open when only they are shown or during selection. */
  const quiet = (row: (typeof listRows)[number]) => row.kind === "marker" && (row.group.marker.kind === "pause" || row.group.marker.kind === "rewind");
  const entries = $derived(markerListEntries(listRows, quiet, row => row.key, !selecting && filters.some(kind => kind !== "pause" && kind !== "rewind")));
  let openRuns = $state<string[]>([]);
  /** Rows under chapters are indented only when chapters are shown. */
  const indent = $derived(visibleChapters.length > 0);
  let confirmOpen = $state<Record<string, boolean>>({});
  /** The hidden place of each delete confirmation: a swipe or a Delete button opens it, so the popup gets its anchor here and not from a click on a trigger. */
  const confirmAnchors = $state<Record<string, HTMLElement>>({});
  const named = (marker: SleepTimelineMarker) => !!(drafts[marker.id] ?? marker.label ?? "").trim();
  const removable = $derived(groups.filter(group => !hasNameDraft(group.marker)).flatMap(group => group.entries).filter(mark => checked.includes(mark.id)));
  const sleepRows = $derived(filters.includes("sleep") ? [...sleepStarts.values()] : []);
  const seekMarkers = $derived(timelineSeekMarkers([
    ...visibleChapters.map(chapter => ({ ...chapter, kind: "chapter" as const, label: chapter.title })),
    ...marks,
    ...visibleReturnPoints.map(point => ({ id: String(point), kind: "returnPoint" as const, time: point })),
    // A sleep start gets its own tick only when no probable sleep row stands there (an earlier version, or a removed first signal).
    ...sleepRows.filter(point => point.time !== point.pausedAt && !allMarks.some(mark => mark.kind === "signal" && Math.abs(mark.time - point.time) < 0.1))
      .map(point => ({ ...point, id: `start:${point.id}`, kind: "sleep" as const, label: text("Sleep", "Сон") })),
  ], duration, russian));
  const title = (mark: SleepTimelineMarker) => (mark.label || markerName(mark.kind, russian)) + " · " + formatTime(mark.time) + (mark.kind === "ab" && mark.end !== undefined ? " - " + formatTime(mark.end) : "");
  /** A segment row starts playback with its loop; other rows go to their time. */
  function pressMarker(marker: SleepTimelineMarker) { if (marker.kind === "ab" && onloop) onloop(marker); else onseek(listTime(marker)); }
  async function change(action: () => Promise<void>) {
    busy = true; failure = "";
    try { await action(); }
    catch (error) { failure = error instanceof Error && error.message.includes(" / ") ? error.message.split(" / ")[russian ? 1 : 0] : text("Cannot save markers or use the clipboard. Check clipboard access and retry.", "Не удалось сохранить маркеры или использовать буфер. Проверьте доступ к буферу и повторите."); }
    finally { busy = false; }
  }
  function hasNameDraft(marker: SleepTimelineMarker) { return drafts[marker.id] !== undefined; }
  function updateName(entries: SleepTimelineMarker[], draft: string) {
    if (!onname) return;
    const marker = entries[0], save = onname;
    drafts[marker.id] = draft;
    checked = checked.filter(id => !entries.some(entry => entry.id === id));
    autosave.schedule(marker.id, async () => {
      await save(entries, draft.trim());
      if (drafts[marker.id] === draft) delete drafts[marker.id];
    });
  }
  function remove(entries: SleepTimelineMarker[]) {
    if (!ondelete || busy) return;
    const removeMarkers = ondelete, marker = entries[0];
    confirmOpen[marker.id] = false;
    void change(async () => { await autosave.finish(); delete drafts[marker.id]; await grouped(1, () => removeMarkers(entries)); pendingDelete = []; checked = []; });
  }
  /** The removal question of the selection: markers and chapters together. Removing a chapter keeps the bookmarks in it. */
  function removeSelected() {
    if (busy) return;
    const markers = pendingDelete.slice(), chapterIds = pendingChapters.slice(), removeMarkers = ondelete, removeChapters = ondeletechapters;
    void change(async () => {
      await autosave.finish();
      const count = new Set(markers.map(marker => groups.find(group => group.entries.includes(marker))?.marker.id ?? marker.id)).size + chapterIds.length;
      await grouped(count, async () => {
        if (markers.length && removeMarkers) await removeMarkers(markers);
        if (chapterIds.length && removeChapters) await removeChapters(chapterIds);
      });
      pendingDelete = []; pendingChapters = []; checked = []; checkedChapters = [];
    });
  }
  /** Unnamed markers go at once; a named marker asks in a small popup first. */
  function requestRemove(entries: SleepTimelineMarker[]) {
    if (named(entries[0])) confirmOpen[entries[0].id] = true;
    else remove(entries);
  }
  /**
   * A hold on a marker starts the selection, also outside the edit mode, and opens no popup (owner choice of 2026-12-29, menu 3): the Player shows "Selected: N" with Copy, Delete and Clear in place of the details tabs.
   * A failed save of names is offered by its notice, not by a menu.
   */
  function markerActions(target: Element) {
    if (target.closest("input, textarea")) return [];
    const markerId = target.closest<HTMLElement>("[data-marker-id]")?.dataset.markerId;
    const group = groups.find(item => item.marker.id === markerId);
    if (group && !hasNameDraft(group.marker)) { selecting = true; checked = [...new Set([...checked, ...group.entries.map(entry => entry.id)])]; navigator.vibrate?.(15); }
    const chapterId = target.closest<HTMLElement>("[data-chapter-id]")?.dataset.chapterId;
    if (chapterId && ondeletechapters) { selecting = true; checkedChapters = [...new Set([...checkedChapters, chapterId])]; navigator.vibrate?.(15); }
    // The finger that made the hold is still down: moving it on selects more rows.
    const row = strokeRowOf(target);
    if (row && pressed && pressed.row.kind === row.kind && pressed.row.id === row.id && !stroke?.active) { const { pointerId, x, y } = pressed; void tick().then(() => { if (!pressed || pressed.pointerId !== pointerId) return; beginStroke(pointerId, row, x, y, true); stroke!.active = true; strokeClick = true; }); }
    return [];
  }
  const selectedGroups = $derived(groups.filter(item => item.entries.some(entry => checked.includes(entry.id))));
  const selectedChapters = $derived(chapterSelecting ? visibleChapters.filter(chapter => checkedChapters.includes(chapter.id)) : []);
  $effect(() => { selection = selecting ? { count: selectedGroups.length + selectedChapters.length, removable: removable.length > 0 && !!ondelete || selectedChapters.length > 0 } : null; });
  /** The actions of the selection bar of the Player. */
  export function copySelected() { const selected = [...selectedChapters.map(chapter => ({ time: chapter.time, label: chapter.title })), ...selectedGroups.map(item => ({ time: item.marker.time, label: item.marker.label || markerName(item.marker.kind, russian) }))].sort((first, second) => first.time - second.time); if (selected.length) void change(async () => { await navigator.clipboard.writeText(markerClipboardText(selected)); }); }
  export function deleteSelected() { pendingDelete = ondelete ? removable.slice() : []; pendingChapters = selectedChapters.map(chapter => chapter.id); }
  export function clearSelection() { selecting = false; checked = []; checkedChapters = []; }
  type MarkerGroup = (typeof groups)[number];
  let editing = $state<string | null>(null);
  // Leaving the edit mode closes an open name field; its draft is saved.
  $effect(() => { if (!editMode) untrack(() => { if (editing) { void autosave.finish(); editing = null; } }); });
  function startEditing(markerId: string) { editing = markerId; }
  /** A chapter name in the edit mode. The draft key starts with "chapter:", so it never meets a marker id. */
  function updateChapterName(id: string, draft: string) {
    if (!onchaptername) return;
    const key = "chapter:" + id, save = onchaptername;
    drafts[key] = draft;
    autosave.schedule(key, async () => {
      // An empty title is not saved; the old title stays until the person types one.
      if (!draft.trim()) return;
      await save(id, draft.trim());
      if (drafts[key] === draft) delete drafts[key];
    });
  }
  /** Opens the name field of a chapter, for the Chapter action of the edit row; the row comes into view by itself. */
  export function editChapter(id: string) {
    if (!filters.includes("chapter")) { const next: MarkerFilter[] = [...chosen, "chapter"]; chosen = next.length === filterOrder.length ? [] : next; onkinds?.(chosen.length ? [...chosen] : [...filterOrder]); }
    selecting = false; editing = "chapter:" + id;
  }
  const isChecked = (group: MarkerGroup) => group.entries.every(entry => checked.includes(entry.id));
  function setChecked(targets: MarkerGroup[], value: boolean, base = checked) {
    const ids = targets.filter(group => !hasNameDraft(group.marker)).flatMap(group => group.entries.map(entry => entry.id));
    checked = value ? [...new Set([...base, ...ids])] : base.filter(id => !ids.includes(id));
  }
  /**
   * In selection mode a hold on a row starts a stroke: moving over other rows sets them all to the new state of the first one, as in KoMandir. A mouse stroke starts at once.
   * The rows are the shown marker and chapter rows in list order, so a stroke goes over chapters too. A hold that starts the selection (markerActions) also starts a stroke, so the same finger can go on over more rows.
   */
  let stroke: { pointerId: number; from: StrokeRow; value: boolean; base: string[]; baseChapters: string[]; active: boolean; x: number; y: number; timer?: ReturnType<typeof setTimeout> } | null = null;
  let strokeClick = false;
  let pressed: { pointerId: number; row: StrokeRow; x: number; y: number } | null = null;
  let cardsElement = $state<HTMLElement>();
  const rowChecked = (row: StrokeRow) => row.kind === "chapter" ? checkedChapters.includes(row.id) : groups.some(group => group.marker.id === row.id && isChecked(group));
  function strokeRowOf(target: EventTarget | null): StrokeRow | null {
    const element = target instanceof Element ? target.closest<HTMLElement>("[data-marker-id], [data-chapter-id]") : null;
    if (!element) return null;
    return element.dataset.markerId ? { kind: "marker", id: element.dataset.markerId } : { kind: "chapter", id: element.dataset.chapterId! };
  }
  function strokeDown(event: PointerEvent) {
    if (busy || event.button !== 0 || (event.target instanceof Element && event.target.closest("input"))) return;
    const row = strokeRowOf(event.target);
    if (!row) return;
    pressed = { pointerId: event.pointerId, row, x: event.clientX, y: event.clientY };
    if (!selecting || row.kind === "chapter" && !chapterSelecting) return;
    beginStroke(event.pointerId, row, event.clientX, event.clientY, !rowChecked(row));
    if (event.pointerType === "mouse") activateStroke();
    else stroke!.timer = setTimeout(activateStroke, 250);
  }
  function beginStroke(pointerId: number, from: StrokeRow, x: number, y: number, value: boolean) {
    stroke = { pointerId, from, value, base: checked.slice(), baseChapters: checkedChapters.slice(), active: false, x, y };
  }
  function activateStroke() {
    if (!stroke) return;
    stroke.active = true; strokeClick = true;
    navigator.vibrate?.(15);
    applyStroke([stroke.from]);
  }
  /** Sets the rows of the stroke to its value; the rows outside it go back to their state from before the stroke. */
  function applyStroke(rows: StrokeRow[]) {
    if (!stroke) return;
    const markerIds = new Set(rows.filter(row => row.kind === "marker").map(row => row.id));
    setChecked(groups.filter(group => markerIds.has(group.marker.id)), stroke.value, stroke.base);
    if (chapterSelecting) checkedChapters = strokeChecked(stroke.baseChapters, rows.filter(row => row.kind === "chapter").map(row => row.id), stroke.value);
  }
  function strokeMove(event: PointerEvent) {
    if (!stroke || event.pointerId !== stroke.pointerId) return;
    if (!stroke.active) { if (Math.hypot(event.clientX - stroke.x, event.clientY - stroke.y) > 8) endStroke(); return; }
    const to = strokeRowOf(document.elementFromPoint(event.clientX, event.clientY));
    if (!to || !cardsElement) return;
    const rows = [...cardsElement.querySelectorAll<HTMLElement>("[data-marker-id], [data-chapter-id]")].map(element => strokeRowOf(element)!).filter(row => row.kind === "marker" || chapterSelecting);
    const range = strokeRange(rows, stroke.from, to);
    if (range.length) applyStroke(range);
  }
  function endStroke() { if (stroke?.timer) clearTimeout(stroke.timer); stroke = null; pressed = null; }
  /** A touch stroke must not scroll the list. */
  function strokeTouchMove(event: TouchEvent) { if (stroke?.active) event.preventDefault(); }
  $effect(() => {
    addEventListener("touchmove", strokeTouchMove, { passive: false });
    return () => removeEventListener("touchmove", strokeTouchMove);
  });
</script>

<svelte:document onvisibilitychange={() => { if (document.hidden) void autosave.finish(); }} />
<svelte:window onpointermove={strokeMove} onpointerup={endStroke} onpointercancel={endStroke} />

<UiContextMenu bind:this={markerMenu} label={text("Marker actions", "Действия с маркерами")} holdOnControls={false} actionsFor={markerActions}>
{#if !listOnly}<div class="player-dock" bind:offsetHeight={dockHeight} style:--player-dock-top={`${stickyTop}px`}>
  {@render header?.()}
  <!-- Slider 3 "all inside one bar" (owner choice of 2026-12-29): one strip of equal cells, colored by the most important marker kind in each cell, with chapter gaps, the A-B segment on its lower edge, return points on its upper edge and a thin white playhead. The transparent slider over it takes the press. The compact player keeps a thinner strip and puts the times beside its title. -->
  <div data-ui-owner="PlaybackTimeline" class="timeline strip-line" class:compact-strip={compactStrip}>
    <div class="track">
      <TimelineStrip {duration} {time} marks={allMarks} chapters={chapterTicks} shown={filters.map(stripKind)} {saved} {abLoop} returnPoints={visibleReturnPoints} compact={compactStrip} label={text("Playback position", "Позиция воспроизведения")} disabled={navigationDisabled} {seekMarkers} {russian} {onseek} />
    </div>
    {#if !compactStrip}
      <span class="time-start" class:seek-preview={previewing} style:min-width={`${formatTime(duration).length}ch`}>{formatTime(time)}</span>
      <span class="chapter-now" title={chapterNow}>{chapterNow}</span>
      <span class="time-end">{duration > 0 ? formatTime(duration) : "--:--"}</span>
    {/if}
  </div>
  {@render footer?.()}
</div>{/if}
<section data-ui-owner="PlaybackTimeline" class="marker-list" aria-label={text("Markers", "Маркеры")} hidden={!allMarks.length && !chapters.length && !visibleReturnPoints.length && !onpaste && !listTools}>
  <!-- In the edit mode the edit row stands above the Select and filter row: the filter stays (owner note of 2026-12-30). The two rows stick together. -->
  {#if listTools || allMarks.length || chapters.length || onpaste}<div class="tools-stack" style:--marker-tools-top={`${stickyTop + (listOnly ? 0 : dockHeight) + listOffset}px`}>
  {#if listTools}<div class="marker-tools edit-tools">{@render listTools()}</div>{/if}
  {#if allMarks.length || chapters.length || onpaste}<!-- The Select check stands left of the filter when the list has markers to select; without them it takes no place and the filter has the full width (owner note of 2026-12-29). -->
  <div class="marker-tools" class:no-select={!ondelete || !allMarks.length && !(ondeletechapters && chapters.length)}>{#if ondelete && (allMarks.length || ondeletechapters && chapters.length)}<div class="selection-slot"><UiButton label={selecting ? text("Finish selecting markers", "Завершить выбор маркеров") : text("Select markers", "Выбрать маркеры")} type="button" variant="icon" path={iconPaths.check} active={selecting} disabled={busy} onclick={() => { selecting = !selecting; checked = []; checkedChapters = []; }} /></div>{/if}
    <div class="marker-filter"><UiFilterSegments label={text("Timeline filter", "Фильтр шкалы")} value={chosen} options={filterOptions} size={compact ? 22 : undefined} onchange={value => { chosen = value.length === filterOrder.length ? [] : value; checked = []; checkedChapters = []; openRuns = []; onkinds?.(chosen.length ? [...chosen] : [...filterOrder]); }} /></div>
  </div>{/if}
  </div>{/if}
  {#if visibleReturnPoints.length}
    <div class="return-list" role="group" aria-label={text("Return points", "Точки возврата")} style:--return-color={timelineMarkerColors.returnPoint}>
      <span class="return-label"><Icon name="history" size={16} />{text("Return", "Возврат")}</span>
      {#each visibleReturnPoints as point (point)}
        <UiButton label={text("Return to continuous playback", "Вернуться к непрерывному прослушиванию") + " · " + formatTime(point)} text={formatTime(point)} disabled={navigationDisabled} onclick={() => onseek(point)} />
      {/each}
    </div>
  {/if}
  {#if pendingDelete.length || pendingChapters.length}
    <UiModalDialog title={text("Confirm marker removal", "Подтвердить удаление маркеров")} layoutKey="marker-removal" onclose={() => { if (!busy) { pendingDelete = []; pendingChapters = []; } }}>
      <p>{text(`Delete selected markers (${pendingDelete.length + pendingChapters.length})?`, `Удалить выбранные маркеры (${pendingDelete.length + pendingChapters.length})?`)}{#if pendingChapters.length}<br />{text("Bookmarks inside the chapters stay.", "Закладки внутри глав останутся.")}{/if}</p>
      {#if failure}<ErrorNotice message={failure} />{/if}
      {#snippet actions()}
        <UiButton tone="danger" label={text("Remove", "Удалить")} text={text("Remove", "Удалить")} disabled={busy} onclick={removeSelected} />
        <UiButton label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} disabled={busy} onclick={() => { pendingDelete = []; pendingChapters = []; }} />
      {/snippet}
    </UiModalDialog>
  {/if}
  {#if failure}<ErrorNotice message={failure} />{/if}
  <ErrorNotice message={autosaveState.error ? text("Cannot save marker names.", "Не удалось сохранить названия маркеров.") : ""} action={{label: text("Retry", "Повторить"), run: () => autosave.retry()}} />
  <div bind:this={cardsElement} class="cards marker-cards" class:indent style:--time-width={`${Math.max(5, formatTime(duration).length)}ch`}>
    {#snippet listRow(row: (typeof listRows)[number])}{#if row.kind === "chapter"}{@const chapter = row.chapter}
      <!-- A seek can land up to a second before the chosen start, so a chapter counts as started from one second before its time. Otherwise a click on a chapter kept the previous one current. -->
      {@const currentChapter = time >= chapter.time - chapterStartTolerance && time < Math.min(chapter.end, (visibleChapters[row.idx + 1]?.time ?? Infinity) - chapterStartTolerance)}
      <MarkerRow class="chapter-row" data-chapter-id={chapter.id} selecting={chapterSelecting} checked={checkedChapters.includes(chapter.id)} checkLabel={text("Select chapter", "Выбрать главу") + " · " + chapter.title} checkDisabled={busy} oncheck={value => { checkedChapters = value ? [...new Set([...checkedChapters, chapter.id])] : checkedChapters.filter(id => id !== chapter.id); }} color={timelineMarkerColors.chapter} icon="chapter" strong current={currentChapter} name={drafts["chapter:" + chapter.id] ?? chapter.title} timeText={formatTime(chapter.time)} timeLabel={formatTime(chapter.time) + " · " + chapter.title} seekDisabled={navigationDisabled || duration <= 0} onseek={() => onseek(chapter.time)} aria-current={currentChapter ? "true" : undefined} onpointerdown={strokeDown} onclickcapture={(event: MouseEvent) => { if (strokeClick && event.detail > 0) { event.preventDefault(); event.stopPropagation(); } strokeClick = false; }}
        editing={!!onchaptername && editing === "chapter:" + chapter.id} inputLabel={text("Chapter title", "Название главы") + " · " + formatTime(chapter.time)} maxlength={4096} disabled={busy}
        onrename={editMode && onchaptername ? () => startEditing("chapter:" + chapter.id) : undefined} onnameinput={value => updateChapterName(chapter.id, value)} oncommit={() => { void autosave.finish(); editing = null; }} oncancel={() => { delete drafts["chapter:" + chapter.id]; editing = null; }} />
    {:else}{@const group = row.group}{@const marker = group.marker}{@const start = marker.kind === "sleep" ? sleepStarts.get(marker.id) : undefined}{@const silent = marker.kind === "pause" || marker.kind === "rewind"}
      <UiSwipeAction label={title(marker)} disabled={!ondelete || selecting || busy || editing === marker.id} leftActions={ondelete ? [{ label: text("Delete marker", "Удалить маркер"), path: iconPaths.delete, tone: "danger", fullSwipe: true, run: () => requestRemove(group.entries) }] : []}>
      <!-- Pauses and rewinds without a name of the person show no text. -->
      <MarkerRow data-marker-id={marker.id} color={timelineMarkerColors[marker.kind]} icon={markerIcons[marker.kind]} name={onname ? drafts[marker.id] ?? marker.label ?? "" : marker.label ?? ""} placeholder={silent ? "" : markerName(marker.kind, russian)} timeText={formatTime(listTime(marker))} timeLabel={title(marker)} seekDisabled={navigationDisabled} onseek={() => pressMarker(marker)}
        editing={!!onname && editing === marker.id} inputLabel={(editing === marker.id ? text("Marker name", "Название маркера") : text("Rename marker", "Переименовать маркер")) + " · " + title(marker)} disabled={busy}
        onrename={onname && editMode ? () => startEditing(marker.id) : undefined} onnameinput={value => updateName(group.entries, value)} oncommit={() => { void autosave.finish(); editing = null; }} oncancel={() => { editing = null; }}
        selecting={!!ondelete && selecting} checked={isChecked(group)} checkLabel={text("Select marker", "Выбрать маркер") + " · " + title(marker)} checkDisabled={busy || hasNameDraft(marker)} oncheck={nextChecked => setChecked([group], nextChecked)}
        onpointerdown={strokeDown} onclickcapture={event => { if (strokeClick && event.detail > 0) { event.preventDefault(); event.stopPropagation(); } strokeClick = false; }}>
        {#snippet extra()}{#if marker.kind === "ab" && marker.end !== undefined && editing !== marker.id}<span class="segment-end" aria-hidden="true">- {formatTime(marker.end)}</span>{/if}{/snippet}
        {#snippet actions()}
          {#if start && start.time !== start.pausedAt}<UiButton label={text("Play from sleep mark", "Воспроизвести от метки сна") + " · " + formatTime(start.time)} variant="icon" path={iconPaths.play} disabled={navigationDisabled || !paused} onclick={() => onresume(start.time)} />{/if}
          {#if ondelete && named(marker)}
            <UiMiniPopup bind:open={() => confirmOpen[marker.id] ?? false, value => { confirmOpen[marker.id] = value; }} anchorElement={confirmAnchors[marker.id]} label={text("Delete marker", "Удалить маркер")} width={220} align="end">
              {#snippet trigger(props)}<span {...props} bind:this={confirmAnchors[marker.id]} class="confirm-anchor" aria-hidden="true"></span>{/snippet}
              <p class="confirm-text">{text(`Delete “${(drafts[marker.id] ?? marker.label ?? "").trim()}”?`, `Удалить «${(drafts[marker.id] ?? marker.label ?? "").trim()}»?`)}</p>
              <div class="confirm-actions"><UiButton label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} onclick={() => confirmOpen[marker.id] = false} /><UiButton label={text("Delete", "Удалить")} text={text("Delete", "Удалить")} tone="danger" disabled={busy} onclick={() => remove(group.entries)} /></div>
            </UiMiniPopup>
          {/if}
        {/snippet}
      </MarkerRow>
      </UiSwipeAction>
    {/if}{/snippet}
    {#each entries as entry (entry.type === "run" ? "run:" + entry.key : entry.row.key)}
      <!-- A new row appears and a removed row fades (src/expand-motion.ts); a long list changes at once. -->
      {#if entry.type === "row"}<div class="row-motion" in:rowIn={entries.length} out:rowOut={entries.length}>{@render listRow(entry.row)}</div>
      {:else}{@const open = openRuns.includes(entry.key)}{@const first = entry.rows[0]!}
        <!-- Pauses and rewinds that follow each other: one row with their icons and the time of the first one; a press opens or closes the run. -->
        <div class="run-row"><UiButton variant="row" class="quiet-run" aria-expanded={open} label={text(`Pauses and rewinds in a row: ${entry.rows.length}`, `Пауз и перемоток подряд: ${entry.rows.length}`) + " · " + formatTime(first.time) + " · " + (open ? text("hide", "скрыть") : text("show", "показать"))} onclick={() => { openRuns = open ? openRuns.filter(key => key !== entry.key) : [...openRuns, entry.key]; }}>
          <span class="run-more">{entry.rows.length > runIconLimit ? `+${entry.rows.length - runIconLimit}` : ""}</span>
          <span class="run-icons">{#each entry.rows.slice(0, runIconLimit) as row (row.key)}{#if row.kind === "marker"}<span style:--marker-color={timelineMarkerColors[row.group.marker.kind]}><Icon name={markerIcons[row.group.marker.kind]} size={16} /></span>{/if}{/each}</span>
          <span class="row-time"><span class="time-text">{formatTime(first.time)}</span></span>
        </UiButton></div>
        {#if open}<div class="run-rows" transition:expand>{#each entry.rows as row (row.key)}{@render listRow(row)}{/each}</div>{/if}
      {/if}
    {/each}
  </div>
</section>
</UiContextMenu>

<style>
  .player-dock { position: sticky; top: calc(var(--app-safe-top) + var(--player-dock-top)); z-index: 20; display: flow-root; background: var(--karatala-color-background); padding-top: 2px; }
  .return-list { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; margin-block: 4px 8px; --karatala-color-text: var(--return-color); }
  .return-label { display: inline-flex; gap: 4px; align-items: center; color: var(--return-color); font-size: var(--ui-font-small); margin-inline-end: 4px; }
  /* The right column of every row: the colored icon of the kind, then the time in one even column (it fits h:mm:ss in a long recording). No badge around the time. */
  .row-time { display: inline-flex; flex: 0 0 auto; align-items: center; gap: 6px; margin-inline-start: auto; color: var(--karatala-color-muted); font-weight: 400; font-variant-numeric: tabular-nums; }
  .time-text { min-width: var(--time-width, 5ch); text-align: end; }
  .run-row :global(.quiet-run) { gap: 8px; width: 100%; min-height: 32px; padding: 4px 8px 4px 6px; border-radius: 4px; background: transparent; color: var(--karatala-color-muted); }
  .run-row :global(.quiet-run:is(:hover:where([data-ui-hover="true"] *), :active):not(:disabled)) { box-shadow: inset 0 0 0 100vmax color-mix(in srgb, var(--karatala-color-text) 12%, transparent); }
  .run-more { flex: 1; text-align: end; font-size: var(--ui-font-small); }
  .run-icons { display: inline-flex; gap: 2px; }
  .run-icons :global(svg) { fill: var(--marker-color); }
  .run-row .row-time { margin-inline-start: 0; }
  /* Slider 3 (owner choice of 2026-12-29): the strip (TimelineStrip.svelte) and a 12 px time row under it; the compact player has no time row. */
  .strip-line { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; grid-template-areas: "track track track" "start chapter end"; gap: 2px 12px; margin: 4px 0; color: var(--karatala-color-text); font-size: var(--ui-font-small); line-height: 12px; font-variant-numeric: tabular-nums; }
  .strip-line.compact-strip { grid-template-areas: "track track track"; margin: 2px 0; }
  .track { grid-area: track; min-width: 0; }
  .time-start { grid-area: start; }
  .time-end { grid-area: end; }
  .time-start.seek-preview { color: var(--karatala-color-focus); }
  .chapter-now { grid-area: chapter; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; text-align: center; color: var(--karatala-color-muted); }
  .tools-stack { position: sticky; top: calc(var(--app-safe-top) + var(--marker-tools-top)); z-index: 19; background: var(--karatala-color-background); }
  /* While a name is typed with the screen keyboard, the tools scroll away with the list, so the rows get the low window. */
  :global(.player.typing-mark) .tools-stack { position: static; }
  .marker-tools { display: grid; grid-template-columns: 28px minmax(0, 1fr); align-items: center; gap: 4px; padding: 5px 0; background: var(--karatala-color-background); }
  /* The filter scrolls sideways, so it clips; 2 px inside at the top (taken back by the margin) leave room for a segment that rises on hover. */
  .marker-filter { display: flex; justify-content: center; min-width: 0; overflow-x: auto; padding-top: 2px; margin-top: -2px; }
  .selection-slot { display: flex; align-items: center; justify-content: center; }
  .marker-tools.no-select, .marker-tools.edit-tools { grid-template-columns: minmax(0, 1fr); }
  .marker-tools.edit-tools { padding: 0; }

  .marker-list { min-width: 0; }
  .cards { display: grid; gap: 2px; }
  .row-motion { min-width: 0; }
  .marker-cards { margin-top: 4px; }
  /* A marker row is lower than the 44px swipe button. The shared slot centers the button item but not its row track, so the icon sat low; center the track too. */
  .marker-cards :global(.swipe-slot) { place-content: center; }
  /* Rows have no colored strip; the page color covers the swipe actions behind a row. Under shown chapters the other rows are indented. */
  .marker-cards.indent :global(.marker-row:not(.chapter-row)), .marker-cards.indent .run-row :global(.quiet-run) { padding-inline-start: 22px; }
  /* In selection mode every check box stands in one column at the left edge, also on chapters; only the name keeps the indent (owner note of 2026-12-29). */
  .marker-cards.indent :global(.marker-row.selecting:not(.chapter-row)) { padding-inline-start: var(--app-space-1); }
  .marker-cards.indent :global(.marker-row.selecting:not(.chapter-row) .marker-select) { margin-inline-end: calc(22px - var(--app-space-1)); }
  .confirm-text { margin: 0 0 8px; overflow-wrap: anywhere; }
  /* Swipe or the context menu deletes a marker. This empty anchor only places the confirmation popup of a named marker. */
  .confirm-anchor { display: block; width: 0; height: 28px; }
  .confirm-actions { display: flex; justify-content: flex-end; gap: 4px; }
  /* The end of a segment, muted beside its name; the start is in the common time column. */
  .segment-end { flex: 0 0 auto; color: var(--karatala-color-muted); font-size: var(--ui-font-small); font-variant-numeric: tabular-nums; }
</style>
