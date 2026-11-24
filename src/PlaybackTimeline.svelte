<script lang="ts">
  import type { SleepMarker, SleepTimelineMarker } from "./sleep";
  import { formatTime } from "./playback";
  import { releasePointerFocus } from "./pointer-input";
  import { combineTimeline, markerKinds, markerName, resumeMarkers } from "./timeline";

  let { time, duration, loading, paused, timeline = [], bookmarks = [], sleepMarker, onseek, onresume }: {
    time: number; duration: number; loading: boolean; paused: boolean;
    timeline?: SleepTimelineMarker[]; bookmarks?: SleepTimelineMarker[]; sleepMarker?: SleepMarker | null;
    onseek: (time: number) => void; onresume: (time: number) => void;
  } = $props();
  const russian = document.documentElement.lang === "ru";
  const text = (english: string, translation: string) => russian ? translation : english;
  let filter = $state("all");
  let selected = $state("");
  const allMarks = $derived(combineTimeline(timeline, bookmarks));
  const marks = $derived(allMarks.filter(mark => filter === "all" || mark.kind === filter));
  const resumes = $derived(resumeMarkers(allMarks, sleepMarker));
  $effect(() => { if (selected && !marks.some(mark => mark.id === selected)) selected = ""; });
  const title = (mark: SleepTimelineMarker) => markerName(mark.kind, russian) + " · " + formatTime(mark.time) + " · " + new Date(mark.createdAt).toLocaleString(russian ? "ru" : "en");
</script>

<div class="timeline">
  <span>{formatTime(time)}</span>
  <div class="track">
    <input aria-label={text("Playback position", "Позиция воспроизведения")} type="range" min="0" max={duration || 1} step="0.1" value={duration > 0 ? Math.min(time, duration) : 0} disabled={!duration || loading} onchange={event => onseek(Number(event.currentTarget.value))} />
    {#if duration > 0 && marks.length}
      <div class="pins" aria-label={text("Recording markers", "Маркеры записи")}>
        {#each marks.filter(mark => mark.time <= duration) as mark (mark.id)}
          <button type="button" class={mark.kind} style:left={`${Math.max(0, Math.min(100, mark.time / duration * 100))}%`} title={title(mark)} aria-label={title(mark)} disabled={loading} onclick={() => { selected = mark.id; onseek(mark.time); }} onpointerup={releasePointerFocus}><span></span></button>
        {/each}
      </div>
    {/if}
  </div>
  <span>{duration > 0 ? formatTime(duration) : "--:--"}</span>
</div>
{#if allMarks.length}
  <div class="marker-tools">
    <label>{text("Markers", "Маркеры")} <select aria-label={text("Marker filter", "Фильтр маркеров")} bind:value={filter}><option value="all">{text("All", "Все")}</option>{#each markerKinds as kind}<option value={kind}>{markerName(kind, russian)}</option>{/each}</select></label>
    <select class="positions" aria-label={text("Go to marker", "Перейти к маркеру")} bind:value={selected} onchange={event => { const mark = marks.find(item => item.id === event.currentTarget.value); if (mark) onseek(mark.time); }} disabled={loading || !marks.length}>
      <option value="">{text("Choose a position", "Выбрать позицию")} · {marks.length}</option>
      {#each [...marks].sort((first, second) => second.createdAt - first.createdAt) as mark (mark.id)}<option value={mark.id}>{title(mark)}</option>{/each}
    </select>
  </div>
{/if}
{#if paused && resumes.length}
  <div class="resume" role="group" aria-label={text("Resume after sleep", "Продолжить после сна")}>
    <span>{text("Continue after sleep", "Продолжить после сна")}</span>
    {#each resumes as mark}<button type="button" disabled={loading} onclick={() => onresume(mark.time)} onpointerup={releasePointerFocus}>{mark.label === "start" ? text("Possible sleep start", "Возможное засыпание") : mark.label === "last" ? text("Last signal", "Последний сигнал") : text("Actual pause", "Фактическая пауза")} {formatTime(mark.time)}</button>{/each}
  </div>
{/if}

<style>
  .timeline { display: flex; align-items: flex-start; gap: 10px; margin: 8px 0; color: #aaa; font-size: 11px; font-variant-numeric: tabular-nums; }
  .timeline > span { padding-top: 4px; }
  .track { flex: 1; min-width: 30px; position: relative; }
  .track:has(.pins) { padding-bottom: 15px; }
  input { display: block; width: 100%; height: 20px; margin: 0; accent-color: var(--ui-accent); }
  .pins { position: relative; margin: 0 7px; }
  .pins button { position: absolute; top: -1px; width: 14px; height: 17px; padding: 2px 5px; transform: translateX(-50%); background: transparent; border: none; cursor: pointer; color: #a3b7cb; }
  .pins button span { display: block; width: 4px; height: 10px; background: currentColor; border-radius: 2px; }
  .pins .bookmark { color: var(--ui-accent); }
  .pins .signal { color: #a0c6a1; }
  .pins .sleep { color: var(--ui-secondary); }
  .marker-tools, .resume { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin: 5px 0; font-size: 11px; color: #aaa; }
  label { display: flex; align-items: center; gap: 5px; }
  select, .resume button { min-height: 28px; padding: 4px 6px; background: var(--ui-control-surface); color: var(--ui-text); border: none; border-radius: 4px; font-size: 11px; max-width: 100%; }
  .positions { flex: 1; min-width: 100px; }
  button:disabled, select:disabled { opacity: 0.5; }
  button:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid var(--ui-accent); outline-offset: 2px; }
</style>
