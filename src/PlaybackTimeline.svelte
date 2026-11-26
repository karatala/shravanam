<script lang="ts">
  import { iconPaths, type IconName } from "./icon-paths";
  import ModalDialog from "@karatala/ui-rachana/ModalDialog.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiPositionSlider from "@karatala/ui-rachana/UiPositionSlider.svelte";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import type { SleepMarker, SleepTimelineMarker } from "./sleep";
  import { formatTime } from "./playback";
  import { combineTimeline, groupTimelinePositions, markerKinds, markerName, resumeMarkers } from "./timeline";
  import SegmentedFilter from "./SegmentedFilter.svelte";

  let { time, duration, loading, paused, timeline = [], bookmarks = [], sleepMarker, onseek, onresume, onname, ondelete }: {
    time: number; duration: number; loading: boolean; paused: boolean;
    timeline?: SleepTimelineMarker[]; bookmarks?: SleepTimelineMarker[]; sleepMarker?: SleepMarker | null;
    onseek: (time: number) => void; onresume: (time: number) => void;
    onname?: (markers: SleepTimelineMarker[], label: string) => Promise<void>; ondelete?: (markers: SleepTimelineMarker[]) => Promise<void>;
  } = $props();
  const russian = document.documentElement.lang === "ru";
  const text = (english: string, translation: string) => russian ? translation : english;
  let filters = $state<SleepTimelineMarker["kind"][]>([...markerKinds]);
  const markerIcons: Record<SleepTimelineMarker["kind"], IconName> = { pause: "pause", rewind: "rewind", signal: "noise", sleep: "moon", bookmark: "bookmark" };
  let drafts = $state<Record<string, string>>({});
  let editingId = $state("");
  let checked = $state<string[]>([]);
  let pendingDelete = $state<SleepTimelineMarker[]>([]);
  let busy = $state(false);
  let failure = $state("");
  let swipe: { id: string; x: number; y: number } | null = null;
  let swiped = false;
  const allMarks = $derived(combineTimeline(timeline, bookmarks));
  const marks = $derived(allMarks.filter(mark => filters.includes(mark.kind)));
  const groups = $derived(groupTimelinePositions(marks));
  const removable = $derived(marks.filter(mark => !mark.label?.trim() && (!checked.length || checked.includes(mark.id))));
  const resumes = $derived(resumeMarkers(allMarks, sleepMarker));
  const title = (mark: SleepTimelineMarker) => (mark.label || markerName(mark.kind, russian)) + " · " + formatTime(mark.time);
  async function change(action: () => Promise<void>) {
    busy = true; failure = "";
    try { await action(); }
    catch { failure = text("Cannot save markers. Try again.", "Не удалось сохранить маркеры. Повторите."); }
    finally { busy = false; }
  }
  function editName(marker: SleepTimelineMarker) {
    editingId = marker.id;
    drafts[marker.id] ??= marker.label ?? "";
    failure = "";
  }
  function cancelName(marker: SleepTimelineMarker) {
    drafts[marker.id] = marker.label ?? "";
    editingId = "";
  }
  function saveName(entries: SleepTimelineMarker[]) {
    if (!onname || busy) return;
    const label = (drafts[entries[0].id] ?? entries[0].label ?? "").trim();
    if (label === (entries[0].label ?? "")) { editingId = ""; return; }
    void change(async () => {
      await onname!(entries, label);
      if (editingId === entries[0].id) editingId = "";
      checked = checked.filter(id => !entries.some(entry => entry.id === id));
    });
  }
  function remove(entries: SleepTimelineMarker[]) {
    if (!ondelete || busy) return;
    void change(async () => { await ondelete!(entries); pendingDelete = []; checked = []; });
  }
  function swipeStart(event: PointerEvent, marker: SleepTimelineMarker) {
    swiped = false; swipe = null;
    const control = event.target instanceof Element ? event.target.closest("input, label, button, form") : null;
    if (!ondelete || marker.label?.trim() || busy || control && !control.classList.contains("marker-position")) return;
    swipe = { id: marker.id, x: event.clientX, y: event.clientY };
  }
  function swipeEnd(event: PointerEvent, entries: SleepTimelineMarker[]) {
    if (swipe?.id === entries[0].id && event.clientX - swipe.x < -70 && Math.abs(event.clientY - swipe.y) < 35) { swiped = true; remove(entries); }
    swipe = null;
  }
  function swipeMove(event: PointerEvent) {
    if (swipe && event.clientX - swipe.x < -12 && Math.abs(event.clientY - swipe.y) < 35 && event.currentTarget instanceof HTMLElement) event.currentTarget.setPointerCapture(event.pointerId);
  }
</script>

<div data-ui-owner="PlaybackTimeline" class="timeline">
  <span>{formatTime(time)}</span>
  <div class="track">
    <UiPositionSlider label={(text("Playback position", "Позиция воспроизведения"))} min={0} max={(duration || 1)} step={0.1} disabled={(!duration || loading)} value={(duration > 0 ? Math.min(time, duration) : 0)} oncommit={value => onseek(value)} />
    {#if duration > 0 && marks.length}
      <div class="pins" aria-label={text("Recording markers", "Маркеры записи")}>
        {#each groups.filter(group => group.marker.time <= duration) as group (group.marker.id)}
          {@const mark = group.marker}
          <span class="pin" style:left={`${Math.max(0, Math.min(100, mark.time / duration * 100))}%`}><UiButton label={title(mark)} type="button" path={iconPaths[markerIcons[mark.kind]]} variant="icon" disabled={loading} onclick={() => onseek(mark.time)} /></span>
        {/each}
      </div>
    {/if}
  </div>
  <span>{duration > 0 ? formatTime(duration) : "--:--"}</span>
</div>
<details data-ui-owner="PlaybackTimeline" class="marker-list">
  <summary>{text("Positions and markers", "Позиции и маркеры")} · {groups.length}{#if paused && resumes.length}<span class="sleep-hint"> · {text("Resume after sleep", "Продолжить после сна")}</span>{/if}</summary>
  {#if paused && resumes.length}<div class="resume" role="group" aria-label={text("Resume after sleep", "Продолжить после сна")}>
    <span>{text("Continue after sleep", "Продолжить после сна")}</span>
    {#each resumes as mark}<UiButton label={String(mark.label === "start" ? text("Possible sleep start", "Возможное засыпание") : mark.label === "last" ? text("Last signal", "Последний сигнал") : text("Actual pause", "Фактическая пауза")) + " · " + String(formatTime(mark.time))} type="button" disabled={loading} onclick={() => onresume(mark.time)} text={String(mark.label === "start" ? text("Possible sleep start", "Возможное засыпание") : mark.label === "last" ? text("Last signal", "Последний сигнал") : text("Actual pause", "Фактическая пауза")) + " · " + String(formatTime(mark.time))} />{/each}
  </div>{/if}
  {#if allMarks.length}<div class="marker-tools"><SegmentedFilter label={text("Marker filter", "Фильтр маркеров")} value={filters} options={markerKinds.map(kind => ({ value: kind, label: markerName(kind, russian), icon: markerIcons[kind] }))} allLabel={text("All", "Все")} iconOnly onchange={value => { filters = value; checked = []; }} />
    {#if ondelete}<div class="removal"><UiButton label={text(`Remove unnamed markers: ${removable.length}`, `Удалить безымянные маркеры: ${removable.length}`)} type="button" disabled={busy || !removable.length} onclick={() => pendingDelete = removable} variant="icon" path={iconPaths["delete"]} /><span>{removable.length}</span></div>{/if}
  </div>{/if}
  {#if pendingDelete.length}
    <ModalDialog title={text("Confirm marker removal", "Подтвердить удаление маркеров")} layoutKey="marker-removal" onclose={() => { if (!busy) pendingDelete = []; }}>
      <p>{text(`Remove ${pendingDelete.length} unnamed markers?`, `Удалить безымянные маркеры: ${pendingDelete.length}?`)}</p>
      {#if failure}<p class="error" role="alert">{failure}</p>{/if}
      {#snippet actions()}
        <UiButton tone="danger" label={text("Remove", "Удалить")} text={text("Remove", "Удалить")} disabled={busy} onclick={() => remove(pendingDelete)} />
        <UiButton label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} disabled={busy} onclick={() => pendingDelete = []} />
      {/snippet}
    </ModalDialog>
  {/if}
  {#if failure}<p class="error" role="alert">{failure}</p>{/if}
  <div class="marker-groups">{#each markerKinds.filter(kind => filters.includes(kind)) as kind}
    {@const entries = groups.filter(group => group.marker.kind === kind)}
    {#if entries.length}<section class="marker-group" aria-label={markerName(kind, russian)}><h4>{markerName(kind, russian)} <span>{entries.length}</span></h4><div class="cards">
      {#each entries as group (group.marker.id)}{@const marker = group.marker}
        <article onpointerdown={event => swipeStart(event, marker)} onpointermove={swipeMove} onpointerup={event => swipeEnd(event, group.entries)} onpointercancel={() => swipe = null} onclickcapture={event => { if (swiped) { event.preventDefault(); event.stopPropagation(); swiped = false; } }}>
          <div class="card-heading">
            {#if ondelete && !marker.label?.trim()}<UiCheckboxButton compact label={text("Select marker", "Выбрать маркер") + " · " + title(marker)} checked={group.entries.every(entry => checked.includes(entry.id))} disabled={busy} onchange={nextChecked => checked = nextChecked ? [...new Set([...checked, ...group.entries.map(entry => entry.id)])] : checked.filter(id => !group.entries.some(entry => entry.id === id))} text="" />{/if}
            <UiButton label={title(marker)} type="button" class="marker-position" disabled={loading} onclick={() => onseek(marker.time)} path={iconPaths[markerIcons[marker.kind]]} text={formatTime(marker.time)} />
            {#if marker.label}<span class="marker-name">{marker.label}</span>{/if}
            {#if group.entries.length > 1}<small>×{group.entries.length}</small>{/if}
            {#if onname}<UiButton label={text("Name marker", "Назвать маркер") + " · " + formatTime(marker.time)} type="button" active={editingId === marker.id} disabled={busy} onclick={() => editingId === marker.id ? cancelName(marker) : editName(marker)} variant="icon" path={iconPaths["edit"]} />{/if}
            {#if ondelete && !marker.label?.trim()}<UiButton label={text("Remove unnamed marker", "Удалить безымянный маркер")} type="button" title={text("Swipe left to remove", "Смахните влево для удаления")} disabled={busy} onclick={() => remove(group.entries)} variant="icon" path={iconPaths["close"]} />{/if}
          </div>
          {#if onname && editingId === marker.id}<form onsubmit={event => { event.preventDefault(); saveName(group.entries); }}><div class="name-field"><UiTextInput type="text" aria-label={text("Marker name", "Название маркера")} maxlength={160} placeholder={text("Name…", "Название…")} value={drafts[marker.id] ?? marker.label ?? ""} oninput={event => drafts[marker.id] = event.currentTarget.value} disabled={busy} /></div><UiButton label={text("Save name", "Сохранить название")} type="submit" variant="icon" path={iconPaths["save"]} disabled={busy} /><UiButton label={text("Cancel", "Отмена")} type="button" variant="icon" path={iconPaths["close"]} disabled={busy} onclick={() => cancelName(marker)} /></form>{/if}
        </article>
      {/each}
    </div></section>{/if}
  {/each}</div>
  {#if !groups.length}<p class="empty">{text("No markers", "Маркеров нет")}</p>{/if}
</details>

<style>
  .timeline { display: flex; align-items: flex-start; gap: 10px; margin: 4px 0; color: #aaa; font-size: 11px; font-variant-numeric: tabular-nums; background: var(--ui-surface); }
  .timeline > span { padding-top: 4px; }
  .track { display: grid; flex: 1; min-width: 30px; }
  .pins { position: relative; height: 26px; margin: 0 7px; }
  .pin { position: absolute; top: 0; transform: translateX(-50%); }

  .marker-tools, .resume { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin: 5px 0; font-size: 11px; color: #aaa; }

  summary:focus-visible { outline: 2px solid var(--ui-accent); outline-offset: 2px; }
  summary { color: var(--ui-text-muted); font-size: 11px; min-height: 22px; cursor: pointer; }
  .marker-list[open] { max-height: 240px; overflow: auto; overscroll-behavior: contain; }
  .sleep-hint { color: var(--ui-secondary); }
  .marker-groups { display: flex; flex-direction: column; gap: 6px; }
  .cards { display: flex; align-items: flex-start; flex-wrap: wrap; gap: 6px; }
  article { box-sizing: border-box; max-width: 100%; padding: 3px; background: var(--ui-subtle-surface); border-radius: 4px; touch-action: pan-y; }
  .card-heading { display: flex; align-items: center; gap: 4px; }
  .marker-name { max-width: 32ch; min-width: 0; overflow-wrap: anywhere; font-size: 12px; }
  .removal { display: flex; align-items: center; gap: 2px; font-variant-numeric: tabular-nums; }
  form { display: flex; align-items: center; gap: 4px; margin-top: 4px; }
  .name-field { flex: 1; min-width: 0; width: 26ch; }
  h4 { margin: 4px 0; color: var(--ui-text-muted); font-size: 11px; font-weight: 500; }
  h4 span, small, .empty { color: var(--ui-text-muted); font-size: 10px; }
  .empty { margin: 5px 0; }
  .error { color: #ffb3a7; font-size: 11px; }
</style>
