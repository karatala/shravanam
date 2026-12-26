<script lang="ts">
  import { localization } from "./localization";
  import { registerApplicationWriter } from "./application-writes";
  import ErrorNotice from "./ErrorNotice.svelte";
  import UiContextMenu from "@karatala/ui-rachana/UiContextMenu.svelte";
  import { markerClipboardText, parseMarkerClipboard, type ClipboardMarker } from "./marker-clipboard";
  import { onDestroy, type Snippet } from "svelte";
  import { iconPaths } from "./icon-paths";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiPositionSlider from "@karatala/ui-rachana/UiPositionSlider.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiMiniPopup from "@karatala/ui-rachana/UiMiniPopup.svelte";
  import UiSwipeAction from "@karatala/ui-rachana/UiSwipeAction.svelte";
  import Icon from "./Icon.svelte";
  import type { SleepMarker, SleepTimelineMarker } from "./sleep";
  import { formatTime, formatPreciseTime } from "./playback";
  import type { AbLoop } from "./playback-modes";
  import { combineTimeline, groupTimelinePositions, markerName, sleepPositions } from "./timeline";
  import { activityMergeSeconds } from "./timeline-preferences";
  import ActivityHeatmap from "./ActivityHeatmap.svelte";
  import TimelineTicks from "./TimelineTicks.svelte";
  import { timelineMarkerColors } from "./timeline-colors";
  import { timelineMarkerIcons as markerIcons, timelineSeekMarkers } from "./timeline-marker-presentation";
  import UiFilterSegments from "@karatala/ui/UiFilterSegments.svelte";
  import { markerListEntries, runIconLimit } from "./marker-list-rows";
  import { EditorAutosave, type AutosaveState } from "./editor-autosave";

  let { time, previewing = false, duration, navigationDisabled, paused, timeline = [], bookmarks = [], sleepMarker, chapters = [], returnPoints = [], abLoop = null, header, footer, stickyTop, compact = false, chapterLine = false, onseek, onresume, onname, ondelete, onpaste, onloop }: {
    time: number; previewing?: boolean; duration: number; navigationDisabled: boolean; paused: boolean;
    chapters?: {id: string; time: number; end: number; title: string}[]; returnPoints?: readonly number[]; abLoop?: AbLoop | null;
    header: Snippet; stickyTop: number; compact?: boolean;
    /** The wide Player puts its control capsules under the timeline. */
    footer?: Snippet;
    /** The wide Player shows both times under the track with the title of the current chapter between them. */
    chapterLine?: boolean;
    timeline?: SleepTimelineMarker[]; bookmarks?: SleepTimelineMarker[]; sleepMarker?: SleepMarker | null;
    onseek: (time: number) => void; onresume: (time: number) => void;
    /** A press on a saved A-B segment: go to its start and repeat it. */
    onloop?: (marker: SleepTimelineMarker) => void;
    onpaste?: (markers: ClipboardMarker[]) => Promise<void>;
    onname?: (markers: SleepTimelineMarker[], label: string) => Promise<void>; ondelete?: (markers: SleepTimelineMarker[]) => Promise<void>;
  } = $props();
  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  type MarkerFilter = SleepTimelineMarker["kind"] | "chapter";
  /** Filter order: bookmark, A-B segment and chapter first, then the neighbour colours sleep and noise, then pause and rewind. */
  const filterOrder: MarkerFilter[] = ["bookmark", "ab", "chapter", "sleep", "signal", "pause", "rewind"];
  /** The chosen kinds; an empty choice shows every kind. */
  let chosen = $state<MarkerFilter[]>([]);
  const filters = $derived(chosen.length ? chosen : filterOrder);
  const visibleReturnPoints = $derived(duration > 0 ? returnPoints.filter(point => point <= duration) : []);
  const chapterStartTolerance = 1;
  const visibleChapters = $derived(filters.includes("chapter") ? chapters.filter(chapter => chapter.time >= 0 && (duration <= 0 || chapter.time <= duration)) : []);
  const chapterNow = $derived(chapterLine ? chapters.filter(chapter => chapter.time - chapterStartTolerance <= time && time < chapter.end).at(-1)?.title ?? "" : "");
  const chapterTicks = $derived(visibleChapters.map(chapter => ({id:chapter.id, time:chapter.time, kind:"chapter" as const})));
  let drafts = $state<Record<string, string>>({});
  let checked = $state<string[]>([]);
  let selecting = $state(false);
  let markerMenu: { openFromTrigger: (trigger: HTMLElement, keyboard: boolean) => boolean };
  let pendingDelete = $state<SleepTimelineMarker[]>([]);
  let busy = $state(false);
  let failure = $state("");
  let autosaveState = $state<AutosaveState>({ pending: 0, saving: false, error: null });
  const autosave = new EditorAutosave(state => { autosaveState = state; });
  export async function flushNames() { await autosave.finish(); if (autosaveState.error) throw autosaveState.error; }
  onDestroy(registerApplicationWriter(async () => { await flushNames(); if (busy) throw new Error(text("Wait for the marker action before continuing.", "Дождитесь завершения действия с маркерами перед продолжением.")); }));
  onDestroy(() => { void autosave.finish(); });
  let dockHeight = $state(0);
  const allMarks = $derived(combineTimeline(timeline, bookmarks));
  const marks = $derived(allMarks.filter(mark => filters.includes(mark.kind)));
  const groups = $derived(groupTimelinePositions(marks, $activityMergeSeconds));
  /** Bookmark pins under the timeline. Without bookmarks the lane takes no space. */
  const pinGroups = $derived(groups.filter(group => group.marker.kind === "bookmark" && duration > 0 && group.marker.time <= duration));
  /** All markers in one list in time order; sleep rows use the time where the countdown started. */
  const sleepStarts = $derived(new Map(sleepPositions(timeline, sleepMarker).map(position => [position.id, position])));
  const listTime = (marker: SleepTimelineMarker) => marker.kind === "sleep" ? sleepStarts.get(marker.id)?.time ?? marker.time : marker.time;
  const timeOrder = $derived([...groups].sort((first, second) => listTime(first.marker) - listTime(second.marker) || first.marker.createdAt - second.marker.createdAt));
  /** Chapters and markers share one list in time order; a chapter goes before a marker at the same time. */
  const listRows = $derived([...visibleChapters.map((chapter, idx) => ({ kind: "chapter" as const, key: "chapter:" + chapter.id, time: chapter.time, chapter, idx })), ...timeOrder.map(group => ({ kind: "marker" as const, key: group.marker.id, time: listTime(group.marker), group }))].sort((first, second) => first.time - second.time || (first.kind === second.kind ? 0 : first.kind === "chapter" ? -1 : 1)));
  /** Each filter segment shows the colored icon of its kind and the number of its rows. */
  const filterOptions = $derived(filterOrder.map(kind => {
    const label = kind === "chapter" ? text("Chapters", "Главы") : kind === "ab" ? text("A-B segments", "Отрезки A-B") : markerName(kind, russian);
    const count = kind === "chapter" ? chapters.length : allMarks.filter(mark => mark.kind === kind).length;
    return { value: kind, label: `${label}: ${count}`, path: iconPaths[kind === "chapter" ? "chapter" : markerIcons[kind]], color: timelineMarkerColors[kind] };
  }));
  /** Pauses and rewinds have no text; when they follow each other they collapse into one row. They stay open when only they are shown or during selection. */
  const quiet = (row: (typeof listRows)[number]) => row.kind === "marker" && (row.group.marker.kind === "pause" || row.group.marker.kind === "rewind");
  const entries = $derived(markerListEntries(listRows, quiet, row => row.key, !selecting && filters.some(kind => kind !== "pause" && kind !== "rewind")));
  let openRuns = $state<string[]>([]);
  /** Rows under chapters are indented only when chapters are shown. */
  const indent = $derived(visibleChapters.length > 0);
  let confirmOpen = $state<Record<string, boolean>>({});
  const named = (marker: SleepTimelineMarker) => !!(drafts[marker.id] ?? marker.label ?? "").trim();
  const removable = $derived(groups.filter(group => !hasNameDraft(group.marker)).flatMap(group => group.entries).filter(mark => checked.includes(mark.id)));
  const sleepRows = $derived(filters.includes("sleep") ? [...sleepStarts.values()] : []);
  const seekMarkers = $derived(timelineSeekMarkers([
    ...visibleChapters.map(chapter => ({ ...chapter, kind: "chapter" as const, label: chapter.title })),
    ...marks,
    ...visibleReturnPoints.map(point => ({ id: String(point), kind: "returnPoint" as const, time: point })),
    ...sleepRows.filter(point => point.time !== point.pausedAt)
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
    void change(async () => { await autosave.finish(); delete drafts[marker.id]; await removeMarkers(entries); pendingDelete = []; checked = []; });
  }
  /** Unnamed markers go at once; a named marker asks in a small popup first. */
  function requestRemove(entries: SleepTimelineMarker[]) {
    if (named(entries[0])) confirmOpen[entries[0].id] = true;
    else remove(entries);
  }
  function markerActions(target: Element) {
    if (target.closest("input, textarea")) return [];
    const markerId = target.closest<HTMLElement>("[data-marker-id]")?.dataset.markerId;
    const group = groups.find(item => item.marker.id === markerId);
    if (group && !hasNameDraft(group.marker)) { selecting = true; checked = [...new Set([...checked, ...group.entries.map(entry => entry.id)])]; }
    const paste = onpaste, pasteDuration = duration, toDelete = removable.slice();
    const selected = groups.filter(item => item.entries.some(entry => checked.includes(entry.id))).map(item => ({ time: item.marker.time, label: item.marker.label || markerName(item.marker.kind, russian) }));
    return [
      ...(autosaveState.error ? [{ label: text("Retry saving names", "Повторить сохранение названий"), path: iconPaths.refresh, disabled: busy, run: () => { void autosave.retry(); } }] : []),
      { label: text("Copy", "Копировать"), path: iconPaths.copy, disabled: busy || !selected.length, run: () => { void change(async () => { await navigator.clipboard.writeText(markerClipboardText(selected)); }); } },
      { label: text("Paste bookmarks", "Вставить закладки"), path: iconPaths.paste, disabled: busy || !paste, run: () => { void change(async () => { const entries = parseMarkerClipboard(await navigator.clipboard.readText(), pasteDuration); await paste!(entries); }); } },
      { label: text("Delete", "Удалить"), path: iconPaths.delete, disabled: busy || !ondelete || !toDelete.length, run: () => pendingDelete = toDelete },
    ];
  }
  type MarkerGroup = (typeof groups)[number];
  let editing = $state<string | null>(null);
  let nameInput = $state<HTMLInputElement>();
  $effect(() => { if (editing && nameInput) { nameInput.focus(); nameInput.select(); } });
  function startEditing(markerId: string) { editing = markerId; }
  const isChecked = (group: MarkerGroup) => group.entries.every(entry => checked.includes(entry.id));
  function setChecked(targets: MarkerGroup[], value: boolean, base = checked) {
    const ids = targets.filter(group => !hasNameDraft(group.marker)).flatMap(group => group.entries.map(entry => entry.id));
    checked = value ? [...new Set([...base, ...ids])] : base.filter(id => !ids.includes(id));
  }
  /** In selection mode a hold on a marker starts a stroke: moving over other markers sets them all to the new state of the first one, as in KoMandir. A mouse stroke starts at once. */
  let stroke: { pointerId: number; from: number; value: boolean; base: string[]; active: boolean; x: number; y: number; timer?: ReturnType<typeof setTimeout> } | null = null;
  let strokeClick = false;
  function strokeDown(event: PointerEvent, group: MarkerGroup) {
    if (!selecting || busy || event.button !== 0 || (event.target instanceof Element && event.target.closest("input"))) return;
    const from = timeOrder.indexOf(group);
    stroke = { pointerId: event.pointerId, from, value: !isChecked(group), base: checked.slice(), active: false, x: event.clientX, y: event.clientY };
    if (event.pointerType === "mouse") activateStroke();
    else stroke.timer = setTimeout(activateStroke, 250);
  }
  function activateStroke() {
    if (!stroke) return;
    stroke.active = true; strokeClick = true;
    navigator.vibrate?.(15);
    setChecked([timeOrder[stroke.from]], stroke.value, stroke.base);
  }
  function strokeMove(event: PointerEvent) {
    if (!stroke || event.pointerId !== stroke.pointerId) return;
    if (!stroke.active) { if (Math.hypot(event.clientX - stroke.x, event.clientY - stroke.y) > 8) endStroke(); return; }
    const id = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-marker-id]")?.dataset.markerId;
    const to = timeOrder.findIndex(group => group.marker.id === id);
    if (to < 0) return;
    setChecked(timeOrder.slice(Math.min(stroke.from, to), Math.max(stroke.from, to) + 1), stroke.value, stroke.base);
  }
  function endStroke() { if (stroke?.timer) clearTimeout(stroke.timer); stroke = null; }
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
<div class="player-dock" bind:offsetHeight={dockHeight} style:--player-dock-top={`${stickyTop}px`}>
  {@render header()}
  <div data-ui-owner="PlaybackTimeline" class="timeline" class:chapter-line={chapterLine}>
    <span class="time-start" class:seek-preview={previewing} style:min-width={`${formatTime(duration).length}ch`}>{formatTime(time)}</span>
    <div class="track" class:has-return={duration > 0}>
      <div class="return-lane" aria-hidden="true" style:--return-color={timelineMarkerColors.returnPoint}>
        {#if abLoop && duration > 0}<span class="ab-range" style:left={`${abLoop.start / duration * 100}%`} style:width={`${((abLoop.end ?? abLoop.start) - abLoop.start) / duration * 100}%`}></span>{/if}
        {#each visibleReturnPoints as point, idx (point)}
          <span class="return-pin" class:latest={idx === 0} style:left={`${point / duration * 100}%`}></span>
        {/each}
      </div>
      <div class="seek">
      <!-- Wide Player (mockup E): an 8 px bar with the played part, 2 px gaps at chapter starts and a 20 px knob, drawn under the transparent slider with the same position math. -->
      {#if chapterLine && duration > 0}<div class="bar" aria-hidden="true" style:--bar-at={Math.max(0, Math.min(time, duration)) / duration}><span class="bar-fill"></span>{#each chapterTicks as tick (tick.id)}{#if tick.time > 0 && tick.time < duration}<span class="bar-gap" style:--gap-at={tick.time / duration}></span>{/if}{/each}<span class="bar-knob"></span></div>{/if}
      <UiPositionSlider label={(text("Playback position", "Позиция воспроизведения"))} min={0} max={(duration || 1)} step={0.1} disabled={(!duration || navigationDisabled)} value={(duration > 0 ? Math.min(time, duration) : 0)}
        precision={{presentation: "overlay", openOnPress: true, coarseLabel: text("Full recording", "Вся запись"), label: text("Precise position", "Точная позиция"), formatValue: formatPreciseTime, span: 30, cancelLabel: text("Cancel seek", "Отменить переход"), rulerUnits: "seconds", markers: seekMarkers}}
        oncommit={value => onseek(value)} />
      </div>
      <ActivityHeatmap timeline={marks} {duration} seconds={$activityMergeSeconds} {russian} cells={chapterLine ? 60 : 0} {time} />
      {#if !chapterLine}<TimelineTicks {duration} points={chapterTicks} />{/if}
        <div class="pins" class:empty={!pinGroups.length} aria-label={text("Recording markers", "Маркеры записи")}>
          {#each pinGroups as group (group.marker.id)}
            {@const mark = group.marker}
            <span class="pin" style:--marker-color={timelineMarkerColors[mark.kind]} style:left={`${Math.max(0, Math.min(100, mark.time / duration * 100))}%`}><UiButton label={title(mark)} type="button" path={iconPaths[markerIcons[mark.kind]]} variant="icon" disabled={navigationDisabled} onclick={() => onseek(mark.time)} /></span>
          {/each}
        </div>
    </div>
    {#if chapterLine}<span class="chapter-now" title={chapterNow}>{chapterNow}</span>{/if}
    <span class="time-end">{duration > 0 ? formatTime(duration) : "--:--"}</span>
  </div>
  {@render footer?.()}
</div>
<section data-ui-owner="PlaybackTimeline" class="marker-list" aria-label={text("Markers", "Маркеры")} hidden={!allMarks.length && !chapters.length && !visibleReturnPoints.length && !onpaste}>
  {#if allMarks.length || chapters.length || onpaste}<div class="marker-tools" style:--marker-tools-top={`${stickyTop + dockHeight}px`}><div class="selection-slot">{#if ondelete}<UiButton label={selecting ? text("Finish selecting markers", "Завершить выбор маркеров") : text("Select markers", "Выбрать маркеры")} type="button" variant="icon" path={iconPaths.check} active={selecting} disabled={busy} onclick={() => { selecting = !selecting; checked = []; }} />{/if}</div>
    <div class="marker-filter"><UiFilterSegments label={text("Timeline filter", "Фильтр шкалы")} value={chosen} options={filterOptions} size={compact ? 22 : undefined} onchange={value => { chosen = value.length === filterOrder.length ? [] : value; checked = []; openRuns = []; }} /></div>
    <div class="removal"><UiButton label={text("Marker actions", "Действия с маркерами")} type="button" disabled={busy} onclick={event => markerMenu.openFromTrigger(event.currentTarget as HTMLElement, event.detail === 0)} variant="icon" path={iconPaths.more} /></div>
  </div>{/if}
  {#if visibleReturnPoints.length}
    <div class="return-list" role="group" aria-label={text("Return points", "Точки возврата")} style:--return-color={timelineMarkerColors.returnPoint}>
      <span class="return-label"><Icon name="history" size={16} />{text("Return", "Возврат")}</span>
      {#each visibleReturnPoints as point (point)}
        <UiButton label={text("Return to continuous playback", "Вернуться к непрерывному прослушиванию") + " · " + formatTime(point)} text={formatTime(point)} disabled={navigationDisabled} onclick={() => onseek(point)} />
      {/each}
    </div>
  {/if}
  {#if pendingDelete.length}
    <UiModalDialog title={text("Confirm marker removal", "Подтвердить удаление маркеров")} layoutKey="marker-removal" onclose={() => { if (!busy) pendingDelete = []; }}>
      <p>{text(`Delete selected markers (${pendingDelete.length})?`, `Удалить выбранные маркеры (${pendingDelete.length})?`)}</p>
      {#if failure}<ErrorNotice message={failure} />{/if}
      {#snippet actions()}
        <UiButton tone="danger" label={text("Remove", "Удалить")} text={text("Remove", "Удалить")} disabled={busy} onclick={() => remove(pendingDelete)} />
        <UiButton label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} disabled={busy} onclick={() => pendingDelete = []} />
      {/snippet}
    </UiModalDialog>
  {/if}
  {#if failure}<ErrorNotice message={failure} />{/if}
  <ErrorNotice message={autosaveState.error ? text("Cannot save marker names.", "Не удалось сохранить названия маркеров.") : ""} action={{label: text("Retry", "Повторить"), run: () => autosave.retry()}} />
  <div class="cards marker-cards" class:indent style:--time-width={`${Math.max(5, formatTime(duration).length)}ch`}>
    {#snippet listRow(row: (typeof listRows)[number])}{#if row.kind === "chapter"}{@const chapter = row.chapter}
      <!-- A seek can land up to a second before the chosen start, so a chapter counts as started from one second before its time. Otherwise a click on a chapter kept the previous one current. -->
      {@const currentChapter = time >= chapter.time - chapterStartTolerance && time < Math.min(chapter.end, (visibleChapters[row.idx + 1]?.time ?? Infinity) - chapterStartTolerance)}
      <div class="chapter-row"><UiButton label={formatTime(chapter.time) + " · " + chapter.title} variant="row" class="chapter-item" aria-current={currentChapter ? "true" : undefined} disabled={navigationDisabled || duration <= 0} onclick={() => onseek(chapter.time)}>
        <span class="chapter-title">{chapter.title}</span><span class="row-time" style:--marker-color={timelineMarkerColors.chapter}><Icon name="chapter" size={16} /><span class="time-text">{formatTime(chapter.time)}</span></span>
      </UiButton></div>
    {:else}{@const group = row.group}{@const marker = group.marker}{@const start = marker.kind === "sleep" ? sleepStarts.get(marker.id) : undefined}{@const silent = marker.kind === "pause" || marker.kind === "rewind"}
      <UiSwipeAction label={title(marker)} disabled={!ondelete || selecting || busy || editing === marker.id} leftActions={ondelete ? [{ label: text("Delete marker", "Удалить маркер"), path: iconPaths.delete, tone: "danger", fullSwipe: true, run: () => requestRemove(group.entries) }] : []}>
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <article data-marker-id={marker.id} class:selecting style:--marker-color={timelineMarkerColors[marker.kind]} onpointerdown={event => strokeDown(event, group)} onclickcapture={event => { if (strokeClick && event.detail > 0) { event.preventDefault(); event.stopPropagation(); } strokeClick = false; }}>
        <form class="card-heading" onsubmit={event => { event.preventDefault(); void autosave.finish(); editing = null; }}>
          {#if ondelete && selecting}<span class="marker-select"><UiCheckboxButton compact label={text("Select marker", "Выбрать маркер") + " · " + title(marker)} checked={isChecked(group)} disabled={busy || hasNameDraft(marker)} onchange={nextChecked => setChecked([group], nextChecked)} text="" /></span>{/if}
          {#if onname && editing === marker.id}
            <div class="name-field"><UiTextInput bind:input={nameInput} type="text" aria-label={text("Marker name", "Название маркера") + " · " + markerName(marker.kind, russian) + " · " + formatTime(marker.time)} maxlength={160} placeholder={markerName(marker.kind, russian)} value={drafts[marker.id] ?? marker.label ?? ""} oninput={event => updateName(group.entries, event.currentTarget.value)} onkeydown={event => { if (event.key === "Escape") { event.preventDefault(); editing = null; } }} onblur={() => { void autosave.finish(); editing = null; }} disabled={busy} /></div>
          {:else if onname}
            <!-- The name is plain text, so a swipe over it works. A click on it opens the name field. Pauses and rewinds without a name of the person show no text. -->
            <!-- Not a button: the shared swipe does not start on buttons. -->
            <span class="marker-name-zone" class:placeholder={!named(marker)} role="button" tabindex="0" aria-label={text("Rename marker", "Переименовать маркер") + " · " + title(marker)} onclick={() => { if (!busy && !selecting) startEditing(marker.id); }} onkeydown={event => { if ((event.key === "Enter" || event.key === " ") && !busy && !selecting) { event.preventDefault(); startEditing(marker.id); } }}>{(drafts[marker.id] ?? marker.label ?? "").trim() || (silent ? "" : markerName(marker.kind, russian))}</span>
          {:else}<span class="marker-name">{marker.label || (silent ? "" : markerName(marker.kind, russian))}</span>{/if}
          {#if marker.kind === "ab" && marker.end !== undefined && editing !== marker.id}<span class="segment-end" aria-hidden="true">- {formatTime(marker.end)}</span>{/if}
          <div class="marker-actions">
            {#if start && start.time !== start.pausedAt}<UiButton label={text("Play from sleep mark", "Воспроизвести от метки сна") + " · " + formatTime(start.time)} variant="icon" path={iconPaths.play} disabled={navigationDisabled || !paused} onclick={() => onresume(start.time)} />{/if}
            {#if ondelete}
              {#if named(marker)}
                <UiMiniPopup bind:open={() => confirmOpen[marker.id] ?? false, value => { confirmOpen[marker.id] = value; }} label={text("Delete marker", "Удалить маркер")} width={220} align="end">
                  {#snippet trigger(props)}<span {...props} class="confirm-anchor" aria-hidden="true"></span>{/snippet}
                  <p class="confirm-text">{text(`Delete “${(drafts[marker.id] ?? marker.label ?? "").trim()}”?`, `Удалить «${(drafts[marker.id] ?? marker.label ?? "").trim()}»?`)}</p>
                  <div class="confirm-actions"><UiButton label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} onclick={() => confirmOpen[marker.id] = false} /><UiButton label={text("Delete", "Удалить")} text={text("Delete", "Удалить")} tone="danger" disabled={busy} onclick={() => remove(group.entries)} /></div>
                </UiMiniPopup>
              {/if}
            {/if}
          </div>
          <!-- The icon of the kind and the time form one right column; a click on them starts playback from the marker. -->
          <button type="button" class="row-time marker-time" aria-label={title(marker)} title={title(marker)} disabled={navigationDisabled} onclick={() => pressMarker(marker)}><Icon name={markerIcons[marker.kind]} size={16} /><span class="time-text">{formatTime(listTime(marker))}</span></button>
        </form>
      </article>
      </UiSwipeAction>
    {/if}{/snippet}
    {#each entries as entry (entry.type === "run" ? "run:" + entry.key : entry.row.key)}
      {#if entry.type === "row"}{@render listRow(entry.row)}
      {:else}{@const open = openRuns.includes(entry.key)}{@const first = entry.rows[0]!}
        <!-- Pauses and rewinds that follow each other: one row with their icons and the time of the first one; a press opens or closes the run. -->
        <div class="run-row"><UiButton variant="row" class="quiet-run" aria-expanded={open} label={text(`Pauses and rewinds in a row: ${entry.rows.length}`, `Пауз и перемоток подряд: ${entry.rows.length}`) + " · " + formatTime(first.time) + " · " + (open ? text("hide", "скрыть") : text("show", "показать"))} onclick={() => { openRuns = open ? openRuns.filter(key => key !== entry.key) : [...openRuns, entry.key]; }}>
          <span class="run-more">{entry.rows.length > runIconLimit ? `+${entry.rows.length - runIconLimit}` : ""}</span>
          <span class="run-icons">{#each entry.rows.slice(0, runIconLimit) as row (row.key)}{#if row.kind === "marker"}<span style:--marker-color={timelineMarkerColors[row.group.marker.kind]}><Icon name={markerIcons[row.group.marker.kind]} size={16} /></span>{/if}{/each}</span>
          <span class="row-time"><span class="time-text">{formatTime(first.time)}</span></span>
        </UiButton></div>
        {#if open}{#each entry.rows as row (row.key)}{@render listRow(row)}{/each}{/if}
      {/if}
    {/each}
  </div>
</section>
</UiContextMenu>

<style>
  .player-dock { position: sticky; top: calc(var(--app-safe-top) + var(--player-dock-top)); z-index: 20; display: flow-root; background: var(--karatala-color-background); padding-top: 2px; }
  .timeline { display: flex; align-items: flex-start; gap: 10px; margin: 4px 0; color: var(--karatala-color-muted); font-size: var(--ui-font-small); font-variant-numeric: tabular-nums; background: var(--karatala-color-background); }
  .timeline > span { padding-top: 4px; }
  .timeline > span.seek-preview { color: var(--karatala-color-focus); }
  .return-lane { position: relative; height: 7px; margin-inline: 7px; }
  .ab-range { position: absolute; bottom: 0; height: 4px; min-width: 3px; border-radius: 2px; background: var(--karatala-color-focus); }
  .return-pin { position: absolute; top: 0; width: 2px; height: 5px; background: var(--return-color); transform: translateX(-50%); opacity: .7; }
  .return-pin.latest { height: 7px; opacity: 1; }
  .timeline:has(.has-return) > span { padding-top: 11px; }
  .return-list { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; margin-block: 4px 8px; --karatala-color-text: var(--return-color); }
  .return-label { display: inline-flex; gap: 4px; align-items: center; color: var(--return-color); font-size: var(--ui-font-small); margin-inline-end: 4px; }
  .timeline:not(:has(.has-return)) .return-lane { height: 0; }
  /* The chapter line: the track takes the full width, the times and the current chapter title are in one row under it. */
  .timeline.chapter-line { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; grid-template-areas: "track track track" "start chapter end"; gap: 0 12px; }
  .timeline.chapter-line > span, .timeline.chapter-line:has(.has-return) > span { padding-top: 0; }
  .chapter-line .track { grid-area: track; }
  .chapter-line .time-start { grid-area: start; }
  .chapter-line .time-end { grid-area: end; }
  .chapter-now { grid-area: chapter; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; text-align: center; }
  /* A chapter is a list row with the surface of a marker card, not a button: it does not rise, and hover changes only its background. */
  .chapter-row :global(.chapter-item) { gap: 8px; width: 100%; min-height: 32px; padding: 4px 6px; border-radius: 4px; background: transparent; white-space: normal; text-align: start; font-weight: 600; }
  .chapter-row :global(.chapter-item:is(:hover:where([data-ui-hover="true"] *), :active):not(:disabled)) { box-shadow: inset 0 0 0 100vmax color-mix(in srgb, var(--karatala-color-text) 12%, transparent); }
  .chapter-row :global(.chapter-item[aria-current="true"]) { color: var(--karatala-color-on-accent); background: var(--karatala-color-accent); }
  .chapter-row :global(.chapter-item[aria-current="true"]:hover:where([data-ui-hover="true"] *):not(:disabled)) { box-shadow: none; background: var(--karatala-color-accent-hover); }
  .chapter-row :global(.chapter-item[aria-current="true"]:active:not(:disabled)) { box-shadow: none; background: var(--karatala-color-accent-pressed); }
  /* The right column of every row: the colored icon of the kind, then the time in one even column (it fits h:mm:ss in a long recording). No badge around the time. */
  .row-time { display: inline-flex; flex: 0 0 auto; align-items: center; gap: 6px; margin-inline-start: auto; color: var(--karatala-color-muted); font-weight: 400; font-variant-numeric: tabular-nums; }
  .row-time :global(svg) { fill: var(--marker-color); }
  .chapter-row :global(.chapter-item[aria-current="true"] .row-time) { color: inherit; }
  .time-text { min-width: var(--time-width, 5ch); text-align: end; }
  .marker-time { padding: 4px 2px; border: none; border-radius: 4px; background: transparent; font: inherit; cursor: pointer; }
  .marker-time:hover:where(:global([data-ui-hover="true"] *)):not(:disabled) { color: var(--karatala-color-text); background: color-mix(in srgb, var(--karatala-color-text) 12%, transparent); }
  .marker-time:disabled { color: var(--karatala-color-on-disabled); cursor: not-allowed; }
  .chapter-title { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .run-row :global(.quiet-run) { gap: 8px; width: 100%; min-height: 32px; padding: 4px 8px 4px 6px; border-radius: 4px; background: transparent; color: var(--karatala-color-muted); }
  .run-row :global(.quiet-run:is(:hover:where([data-ui-hover="true"] *), :active):not(:disabled)) { box-shadow: inset 0 0 0 100vmax color-mix(in srgb, var(--karatala-color-text) 12%, transparent); }
  .run-more { flex: 1; text-align: end; font-size: var(--ui-font-small); }
  .run-icons { display: inline-flex; gap: 2px; }
  .run-icons :global(svg) { fill: var(--marker-color); }
  .run-row .row-time { margin-inline-start: 0; }
  .track { display: grid; flex: 1; min-width: 30px; }
  .seek { position: relative; min-width: 0; }
  /* Wide Player bar, mockup E proportions (sizes times --app-mockup-scale): pins above it, the bar with chapter gaps and a knob, then the activity cells and the time row. */
  .chapter-line { --m: var(--app-mockup-scale); --track: calc(8px * var(--m)); --knob: calc(20px * var(--m)); }
  .chapter-line .pins { order: -1; height: calc(24px * var(--m)); margin: 0; }
  .chapter-line .pin { --karatala-color-muted: var(--karatala-color-focus); --karatala-color-text: var(--karatala-color-focus); }
  .chapter-line .pin :global(.ui-button.is-icon) { width: 18px !important; min-width: 18px !important; height: 18px !important; min-height: 18px !important; background: transparent; }
  .chapter-line .pin :global(.ui-button.is-icon svg) { width: 12px; height: 12px; opacity: 1; }
  .chapter-line .return-lane { margin-inline: calc(var(--knob) / 2); }
  .chapter-line .seek :global(.position-control) { --position-thumb-size: var(--knob); height: calc(28px * var(--m)); }
  .chapter-line .seek :global(.position-slider) { position: relative; z-index: 1; height: calc(28px * var(--m)); }
  .chapter-line .seek :global(.position-slider::-webkit-slider-runnable-track) { height: var(--track); background: transparent; }
  .chapter-line .seek :global(.position-slider::-moz-range-track) { height: var(--track); background: transparent; }
  .chapter-line .seek :global(.position-slider::-webkit-slider-thumb) { margin-top: calc((var(--track) - var(--knob)) / 2); opacity: 0; }
  .chapter-line .seek :global(.position-slider::-moz-range-thumb) { opacity: 0; }
  .bar { --bar-x: calc(var(--knob) / 2 + var(--bar-at) * (100% - var(--knob))); position: absolute; inset: 0; pointer-events: none; }
  .bar::before { content: ""; position: absolute; inset-inline: 0; top: calc(50% - var(--track) / 2); height: var(--track); border-radius: calc(var(--track) / 2); background: color-mix(in srgb, var(--karatala-color-neutral) 93%, var(--karatala-color-background)); }
  .bar-fill { position: absolute; left: 0; top: calc(50% - var(--track) / 2); width: var(--bar-x); height: var(--track); border-radius: calc(var(--track) / 2); background: var(--karatala-color-accent); }
  .bar-gap { position: absolute; left: calc(var(--knob) / 2 + var(--gap-at) * (100% - var(--knob))); top: calc(50% - var(--track) / 2); width: 2px; height: var(--track); margin-left: -1px; background: var(--karatala-color-background); }
  .bar-knob { position: absolute; left: var(--bar-x); top: calc(50% - var(--knob) / 2); width: var(--knob); height: var(--knob); margin-left: calc(var(--knob) / -2); border-radius: 50%; background: var(--karatala-color-text); }
  .chapter-line :global(.activity-cells) { height: calc(10px * var(--m)); }
  .timeline.chapter-line { color: var(--karatala-color-text); font-size: var(--ui-font-normal); }
  .timeline.chapter-line > .time-start, .timeline.chapter-line > .time-end, .timeline.chapter-line > .chapter-now { padding-top: calc(4px * var(--m)); }
  .chapter-line .chapter-now { color: var(--karatala-color-muted); }
  .pins { position: relative; height: 26px; margin: 0 7px; }
  .pins.empty { height: 0; }
  .pin { position: absolute; top: 0; transform: translateX(-50%); }
  .pin { --karatala-color-muted: var(--marker-color); }

  .marker-tools { position: sticky; top: calc(var(--app-safe-top) + var(--marker-tools-top)); z-index: 19; display: grid; grid-template-columns: 28px minmax(0, 1fr) 28px; align-items: center; gap: 4px; padding: 5px 0; background: var(--karatala-color-background); }
  /* The filter scrolls sideways, so it clips; 2 px inside at the top (taken back by the margin) leave room for a segment that rises on hover. */
  .marker-filter { display: flex; justify-content: center; min-width: 0; overflow-x: auto; padding-top: 2px; margin-top: -2px; }
  .selection-slot, .removal { display: flex; align-items: center; justify-content: center; }

  .marker-list { min-width: 0; }
  .cards { display: grid; gap: 2px; }
  .marker-cards { margin-top: 4px; }
  /* A marker row is lower than the 44px swipe button. The shared slot centers the button item but not its row track, so the icon sat low; center the track too. */
  .marker-cards :global(.swipe-slot) { place-content: center; }
  /* Rows have no colored strip; the page color covers the swipe actions behind a row. Under shown chapters the other rows are indented. */
  .marker-cards article { background: var(--karatala-color-background); transition: transform .15s, opacity .15s; }
  .marker-cards.indent article, .marker-cards.indent .run-row :global(.quiet-run) { padding-inline-start: 22px; }
  .confirm-text { margin: 0 0 8px; overflow-wrap: anywhere; }
  /* Swipe or the context menu deletes a marker. This empty anchor only places the confirmation popup of a named marker. */
  .confirm-anchor { display: block; width: 0; height: 28px; }
  .confirm-actions { display: flex; justify-content: flex-end; gap: 4px; }
  article { width: 100%; box-sizing: border-box; max-width: 100%; padding: 3px; background: var(--karatala-color-surface); border-radius: 4px; touch-action: pan-y; }
  .card-heading { display: flex; align-items: center; gap: 3px; margin: 0; }
  .marker-name { max-width: 32ch; min-width: 0; overflow-wrap: anywhere; font-size: var(--ui-font-normal); }
  .marker-name-zone { flex: 1; min-width: 0; min-height: 28px; display: flex; align-items: center; padding-inline: 6px; overflow-wrap: anywhere; font-size: var(--ui-font-normal); cursor: text; }
  .marker-name-zone.placeholder { color: var(--karatala-color-muted); }
  /* The end of a segment, muted beside its name; the start is in the common time column. */
  .marker-name-zone:has(+ .segment-end) { flex: 0 1 auto; }
  .segment-end { flex: 0 0 auto; color: var(--karatala-color-muted); font-size: var(--ui-font-small); font-variant-numeric: tabular-nums; }
  /* In selection mode a held stroke selects markers; the page does not take the gesture. */
  article.selecting { user-select: none; -webkit-user-select: none; }
  .name-field { flex: 1; min-width: 0; }
  .marker-actions { display: flex; align-items: center; gap: 3px; margin-left: auto; }
  .marker-select { display: flex; flex: 0 0 26px; align-items: center; justify-content: center; }
</style>
