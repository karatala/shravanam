<script lang="ts">
  import UiPositionSlider from "@karatala/ui-rachana/UiPositionSlider.svelte";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import { iconPaths } from "./icon-paths";
  import { formatTime } from "./playback";
  import { nearbyEditorPoints, type EditorPoint } from "./editor-timeline";
  let { time, duration, points, disabled = false, onseek, onselect, russian }: { time: number; duration: number; points: EditorPoint[]; disabled?: boolean; onseek: (time: number) => unknown; onselect: (point: EditorPoint) => unknown; russian: boolean } = $props();
  const nearby = $derived(nearbyEditorPoints(points, time));
  const icons = { chapter: iconPaths.chapter, bookmark: iconPaths.bookmark, note: iconPaths.note, subtitle: iconPaths.subtitles };
  const labels = $derived({ chapter: russian ? "Глава" : "Chapter", bookmark: russian ? "Закладка" : "Bookmark", note: russian ? "Заметка" : "Note", subtitle: russian ? "Субтитры" : "Subtitles" });
</script>

<section class="editor-timeline" aria-label={russian ? "Материалы на шкале времени" : "Materials on timeline"}>
  <div class="position"><span>{formatTime(time)}</span><div class="track"><UiPositionSlider label={russian ? "Позиция в редакторе" : "Editor position"} min={0} max={duration || 1} value={duration ? Math.min(time, duration) : 0} disabled={disabled || !duration} step={0.1} oncommit={onseek} />
    {#if duration > 0}<svg class="ticks" viewBox="0 0 1000 10" preserveAspectRatio="none" aria-hidden="true">{#each points.filter(point => point.time <= duration).slice(0, 3000) as point (point.id)}<rect class={point.kind} x={Math.max(0, point.time / duration * 1000)} y="0" width={point.end ? Math.max(2, (point.end - point.time) / duration * 1000) : 3} height="10" />{/each}</svg>{/if}
  </div><span>{duration ? formatTime(duration) : "--:--"}</span></div>
  <div class="nearby">{#each nearby as point (point.id)}<div class="point" class:chapter={point.kind === "chapter"} class:bookmark={point.kind === "bookmark"} class:note={point.kind === "note"} class:subtitle={point.kind === "subtitle"}><UiButton label={`${labels[point.kind]} · ${formatTime(point.time)} · ${point.label}`} path={icons[point.kind]} text={formatTime(point.time)} disabled={disabled} onclick={() => onselect(point)} /><span>{point.label || labels[point.kind]}</span></div>{/each}</div>
</section>

<style>
  .editor-timeline { margin: 4px 0 8px; padding: 4px 0; }
  .position { display: flex; gap: 6px; align-items: start; font-size: 10px; font-variant-numeric: tabular-nums; color: var(--ui-text-muted); }
  .position > span { padding-top: 5px; }
  .track { flex: 1; min-width: 0; }
  .ticks { display: block; width: calc(100% - 14px); margin: 0 7px; height: 5px; overflow: hidden; }
  .chapter { fill: #c4abe8; color: #c4abe8; } .bookmark { fill: #efbf70; color: #efbf70; } .note { fill: #8fc8b5; color: #8fc8b5; } .subtitle { fill: #7eafda; color: #7eafda; }
  .nearby { display: grid; align-content: start; gap: 3px; margin-top: 5px; height: 58px; overflow-y: auto; }
  .point { display: flex; align-items: start; gap: 6px; font-size: 11px; }
  .point > span { min-width: 0; overflow-wrap: anywhere; padding-top: 4px; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
</style>
