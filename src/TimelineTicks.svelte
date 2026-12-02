<script lang="ts">
  import type { EditorPoint } from "./editor-timeline";
  import { timelineMarkerColors } from "./timeline-colors";

  let { duration, points }: { duration: number; points: readonly Pick<EditorPoint, "id" | "time" | "kind" | "end">[] } = $props();
  const rows = { chapter: 0, bookmark: 3, note: 6, subtitle: 9 };
  const visible = $derived(duration > 0 ? points.filter(point => point.time >= 0 && point.time <= duration).slice(0, 3000) : []);
</script>

{#if duration > 0}
  <div class="ticks" aria-hidden="true">
    {#each visible as point (point.id)}
      {@const range = (point.kind === "note" || point.kind === "subtitle") && point.end !== undefined && point.end > point.time ? Math.min(duration, point.end) - point.time : 0}
      <span class:range={range > 0} data-marker-kind={point.kind} style:left={`${point.time / duration * 100}%`} style:top={`${rows[point.kind]}px`} style:width={range > 0 ? `${range / duration * 100}%` : "2px"} style:background={timelineMarkerColors[point.kind]}></span>
    {/each}
  </div>
{/if}

<style>
  .ticks { position: relative; height: 11px; margin-inline: 7px; pointer-events: none; }
  span { position: absolute; height: 2px; min-width: 1px; border-radius: 1px; transform: translateX(-50%); }
  .range { transform: none; }
</style>
