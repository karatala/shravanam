<script lang="ts">
  import type { SleepMarker, SleepTimelineMarker } from "./sleep";
  import { formatTime } from "./playback";
  import { releasePointerFocus } from "@karatala/dom-input";
  import { combineTimeline, groupTimelinePositions, markerKinds, markerName, resumeMarkers } from "./timeline";
  import Icon from "./Icon.svelte";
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
  let drafts = $state<Record<string, string>>({});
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
  function saveName(entries: SleepTimelineMarker[]) {
    if (!onname) return;
    const label = (drafts[entries[0].id] ?? entries[0].label ?? "").trim();
    if (label === (entries[0].label ?? "")) return;
    void change(() => onname!(entries, label));
  }
  function remove(entries: SleepTimelineMarker[]) {
    if (!ondelete || busy) return;
    void change(async () => { await ondelete!(entries); pendingDelete = []; checked = []; });
  }
  function swipeStart(event: PointerEvent, marker: SleepTimelineMarker) {
    swiped = false; swipe = null;
    if (marker.label?.trim() || busy || (event.target instanceof HTMLElement && event.target.closest("input, label"))) return;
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

<div class="timeline">
  <span>{formatTime(time)}</span>
  <div class="track">
    <input aria-label={text("Playback position", "Позиция воспроизведения")} type="range" min="0" max={duration || 1} step="0.1" value={duration > 0 ? Math.min(time, duration) : 0} disabled={!duration || loading} onchange={event => onseek(Number(event.currentTarget.value))} />
    {#if duration > 0 && marks.length}
      <div class="pins" aria-label={text("Recording markers", "Маркеры записи")}>
        {#each groups.filter(group => group.marker.time <= duration) as group (group.marker.id)}
          {@const mark = group.marker}
          <button type="button" class={mark.kind} style:left={`${Math.max(0, Math.min(100, mark.time / duration * 100))}%`} title={title(mark)} aria-label={title(mark)} disabled={loading} onclick={() => onseek(mark.time)} onpointerup={releasePointerFocus}><span></span></button>
        {/each}
      </div>
    {/if}
  </div>
  <span>{duration > 0 ? formatTime(duration) : "--:--"}</span>
</div>
<details class="marker-list">
  <summary>{text("Positions and markers", "Позиции и маркеры")} · {groups.length}{#if paused && resumes.length}<span class="sleep-hint"> · {text("Resume after sleep", "Продолжить после сна")}</span>{/if}</summary>
  {#if paused && resumes.length}<div class="resume" role="group" aria-label={text("Resume after sleep", "Продолжить после сна")}>
    <span>{text("Continue after sleep", "Продолжить после сна")}</span>
    {#each resumes as mark}<button type="button" disabled={loading} onclick={() => onresume(mark.time)} onpointerup={releasePointerFocus}>{mark.label === "start" ? text("Possible sleep start", "Возможное засыпание") : mark.label === "last" ? text("Last signal", "Последний сигнал") : text("Actual pause", "Фактическая пауза")} {formatTime(mark.time)}</button>{/each}
  </div>{/if}
  <div class="marker-tools"><SegmentedFilter label={text("Marker filter", "Фильтр маркеров")} value={filters} options={markerKinds.map(kind => ({ value: kind, label: markerName(kind, russian) }))} allLabel={text("All", "Все")} onchange={value => { filters = value; checked = []; }} />
    {#if ondelete}<button type="button" title={text("Remove selected unnamed markers", "Удалить выбранные безымянные маркеры")} disabled={busy || !removable.length} onclick={() => pendingDelete = removable} onpointerup={releasePointerFocus}><Icon name="delete" size={16} />{text("Unnamed", "Безымянные")} · {removable.length}</button>{/if}
  </div>
  {#if pendingDelete.length}<div class="confirmation" role="group" aria-label={text("Confirm marker removal", "Подтвердить удаление маркеров")}><span>{text(`Remove ${pendingDelete.length} unnamed markers?`, `Удалить безымянные маркеры: ${pendingDelete.length}?`)}</span><button type="button" disabled={busy} onclick={() => remove(pendingDelete)} onpointerup={releasePointerFocus}>{text("Remove", "Удалить")}</button><button type="button" onclick={() => pendingDelete = []} onpointerup={releasePointerFocus}>{text("Cancel", "Отмена")}</button></div>{/if}
  {#if failure}<p class="error" role="alert">{failure}</p>{/if}
  <div class="marker-groups">{#each markerKinds.filter(kind => filters.includes(kind)) as kind}
    {@const entries = groups.filter(group => group.marker.kind === kind)}
    {#if entries.length}<section class="marker-group" aria-label={markerName(kind, russian)}><h4>{markerName(kind, russian)} <span>{entries.length}</span></h4><div class="cards">
      {#each entries as group (group.marker.id)}{@const marker = group.marker}
        <article onpointerdown={event => swipeStart(event, marker)} onpointermove={swipeMove} onpointerup={event => swipeEnd(event, group.entries)} onpointercancel={() => swipe = null} onclickcapture={event => { if (swiped) { event.preventDefault(); event.stopPropagation(); swiped = false; } }}>
          <div class="card-heading">{#if ondelete && !marker.label?.trim()}<input type="checkbox" aria-label={text("Select marker", "Выбрать маркер")} checked={group.entries.every(entry => checked.includes(entry.id))} onchange={event => checked = event.currentTarget.checked ? [...new Set([...checked, ...group.entries.map(entry => entry.id)])] : checked.filter(id => !group.entries.some(entry => entry.id === id))} />{/if}<button type="button" class="position" disabled={loading} onclick={() => onseek(marker.time)} onpointerup={releasePointerFocus}>{formatTime(marker.time)}</button>{#if group.entries.length > 1}<small>×{group.entries.length}</small>{/if}{#if ondelete && !marker.label?.trim()}<button type="button" data-icon-action aria-label={text("Remove unnamed marker", "Удалить безымянный маркер")} title={text("Swipe left to remove", "Смахните влево для удаления")} disabled={busy} onclick={() => remove(group.entries)} onpointerup={releasePointerFocus}><Icon name="close" size={16} /></button>{/if}</div>
          {#if onname}<form onsubmit={event => { event.preventDefault(); saveName(group.entries); }}><input type="text" aria-label={text("Marker name", "Название маркера")} maxlength="160" placeholder={text("Name…", "Название…")} value={drafts[marker.id] ?? marker.label ?? ""} oninput={event => drafts[marker.id] = event.currentTarget.value} onchange={() => saveName(group.entries)} disabled={busy} /></form>{:else if marker.label}<span>{marker.label}</span>{/if}
        </article>
      {/each}
    </div></section>{/if}
  {/each}</div>
  {#if !groups.length}<p class="empty">{text("No markers", "Маркеров нет")}</p>{/if}
</details>

<style>
  .timeline { display: flex; align-items: flex-start; gap: 10px; margin: 8px 0; color: #aaa; font-size: 11px; font-variant-numeric: tabular-nums; background: var(--ui-surface); }
  .timeline > span { padding-top: 4px; }
  .track { flex: 1; min-width: 30px; position: relative; padding-bottom: 15px; }
  input[type="range"] { display: block; width: 100%; height: 20px; margin: 0; accent-color: var(--ui-accent); }
  .pins { position: relative; margin: 0 7px; }
  .pins button { position: absolute; top: -1px; width: 14px; height: 17px; padding: 2px 5px; transform: translateX(-50%); background: transparent; border: none; cursor: pointer; color: #a3b7cb; }
  .pins button span { display: block; width: 4px; height: 10px; background: currentColor; border-radius: 2px; }
  .pins .bookmark { color: var(--ui-accent); }
  .pins .signal { color: #a0c6a1; }
  .pins .sleep { color: var(--ui-secondary); }
  .marker-tools, .resume { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin: 5px 0; font-size: 11px; color: #aaa; }
  button { min-height: 26px; padding: 3px 6px; background: var(--ui-control-surface); color: var(--ui-text); border: none; border-radius: 4px; font-size: 11px; }
  button:disabled { opacity: 0.5; }
  button:focus-visible, input:focus-visible, summary:focus-visible { outline: 2px solid var(--ui-accent); outline-offset: 2px; }
  summary { color: var(--ui-text-muted); font-size: 11px; min-height: 22px; cursor: pointer; }
  .marker-list[open] { max-height: 240px; overflow: auto; overscroll-behavior: contain; }
  .sleep-hint { color: var(--ui-secondary); }
  .marker-groups { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(160px, 100%), 1fr)); gap: 8px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(150px, 100%), 1fr)); gap: 6px; }
  article { padding: 6px; background: var(--ui-subtle-surface); border-radius: 4px; touch-action: pan-y; }
  .card-heading, .confirmation { display: flex; align-items: center; gap: 6px; }
  .card-heading input { margin: 0; accent-color: var(--ui-accent); }
  .card-heading .position { flex: 1; justify-content: start; font-variant-numeric: tabular-nums; text-align: left; }
  form input { width: 100%; min-width: 0; box-sizing: border-box; margin-top: 4px; padding: 4px; background: transparent; border: none; color: var(--ui-text); font-size: 12px; }
  h4 { margin: 8px 0 4px; color: var(--ui-text-muted); font-size: 11px; font-weight: 500; }
  h4 span, small, .empty { color: var(--ui-text-muted); font-size: 10px; }
  .error { color: #ffb3a7; font-size: 11px; }
</style>
