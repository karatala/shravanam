<script lang="ts">
  import UiPositionSlider from "@karatala/ui-rachana/UiPositionSlider.svelte";
  import { formatPreciseTime, formatTime } from "./playback";
  import { type EditorPoint } from "./editor-timeline";
  import ActivityHeatmap from "./ActivityHeatmap.svelte";
  import TimelineTicks from "./TimelineTicks.svelte";
  import { activityMergeSeconds } from "./timeline-preferences";
  import { timelineSeekMarkers } from "./timeline-marker-presentation";
  import type { SleepTimelineMarker } from "./sleep";
  let { time, previewing = false, duration, points, activity = [], disabled = false, onseek, russian }: { time: number; previewing?: boolean; duration: number; points: EditorPoint[]; activity?: SleepTimelineMarker[]; disabled?: boolean; onseek: (time: number) => unknown; russian: boolean } = $props();
  const seekMarkers = $derived(timelineSeekMarkers([...points, ...activity.filter(marker => marker.kind !== "bookmark")], duration, russian));
</script>

<section class="editor-timeline" aria-label={russian ? "Материалы на шкале времени" : "Materials on timeline"}>
  <div class="position"><span class:seek-preview={previewing} style:min-width={`${formatTime(duration).length}ch`}>{formatTime(time)}</span><div class="track">
    <UiPositionSlider label={russian ? "Позиция в редакторе" : "Editor position"} min={0} max={duration || 1} value={duration ? Math.min(time, duration) : 0} disabled={disabled || !duration} step={0.1}
      precision={{presentation: "overlay", openOnPress: true, coarseLabel: russian ? "Вся запись" : "Full recording", label: russian ? "Точная позиция" : "Precise position", formatValue: formatPreciseTime, span: 30, cancelLabel: russian ? "Отменить переход" : "Cancel seek", rulerUnits: "seconds", markers: seekMarkers}}
      oncommit={onseek} />
    <ActivityHeatmap timeline={activity} {duration} seconds={$activityMergeSeconds} {russian} />
    <TimelineTicks {duration} {points} />
  </div><span>{duration ? formatTime(duration) : "--:--"}</span></div>

</section>

<style>
  .editor-timeline { margin: 0; }
  .position { display: flex; gap: 6px; align-items: start; font-size: var(--ui-font-small); font-variant-numeric: tabular-nums; color: var(--karatala-color-muted); }
  .position > span { padding-top: 5px; }
  .position > span.seek-preview { color: var(--karatala-color-focus); }
  .track { flex: 1; min-width: 0; }
</style>
