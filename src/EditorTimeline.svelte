<script lang="ts">
  import UiPositionSlider from "@karatala/ui-rachana/UiPositionSlider.svelte";
  import { formatPreciseTime, formatTime } from "./playback";
  import { type EditorPoint } from "./editor-timeline";
  import ActivityHeatmap from "./ActivityHeatmap.svelte";
  import { activityMergeSeconds } from "./timeline-preferences";
  import type { SleepTimelineMarker } from "./sleep";
  let { time, duration, points, activity = [], disabled = false, onseek, russian }: { time: number; duration: number; points: EditorPoint[]; activity?: SleepTimelineMarker[]; disabled?: boolean; onseek: (time: number) => unknown; russian: boolean } = $props();
</script>

<section class="editor-timeline" aria-label={russian ? "Материалы на шкале времени" : "Materials on timeline"}>
  <div class="position"><span>{formatTime(time)}</span><div class="track"><UiPositionSlider label={russian ? "Позиция в редакторе" : "Editor position"} min={0} max={duration || 1} value={duration ? Math.min(time, duration) : 0} disabled={disabled || !duration} step={0.1} precision={{label: russian ? "Точная позиция" : "Precise position", formatValue: formatPreciseTime, span: 30, cancelLabel: russian ? "Отменить переход" : "Cancel seek"}} oncommit={onseek} />
    <ActivityHeatmap timeline={activity} {duration} seconds={$activityMergeSeconds} {russian} />
    {#if duration > 0}<svg class="ticks" viewBox="0 0 1000 10" preserveAspectRatio="none" aria-hidden="true">{#each points.filter(point => point.time <= duration).slice(0, 3000) as point (point.id)}<rect class={point.kind} x={Math.max(0, point.time / duration * 1000)} y="0" width={point.end ? Math.max(2, (point.end - point.time) / duration * 1000) : 3} height="10" />{/each}</svg>{/if}
  </div><span>{duration ? formatTime(duration) : "--:--"}</span></div>

</section>

<style>
  .editor-timeline { margin: 0; }
  .position { display: flex; gap: 6px; align-items: start; font-size: 10px; font-variant-numeric: tabular-nums; color: var(--ui-text-muted); }
  .position > span { padding-top: 5px; }
  .track { flex: 1; min-width: 0; }
  .ticks { display: block; width: calc(100% - 14px); margin: 0 7px; height: 5px; overflow: hidden; }
  .chapter { fill: #c4abe8; color: #c4abe8; } .bookmark { fill: #efbf70; color: #efbf70; } .note { fill: #8fc8b5; color: #8fc8b5; } .subtitle { fill: #7eafda; color: #7eafda; }
</style>
