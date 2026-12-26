<script lang="ts">
  import { activityHeatmap, markerKinds, markerName } from "./timeline";
  import { timelineMarkerColors } from "./timeline-colors";
  import { formatTime } from "./playback";
  import type { SleepTimelineMarker } from "./sleep";
  /** cells: the wide Player shows the same activity as a row of equal cells (mockup E): passed, active and not yet played; time is the current position. */
  let { timeline, duration, seconds, russian, cells = 0, time = 0 }: { timeline: SleepTimelineMarker[]; duration: number; seconds: number; russian: boolean; cells?: number; time?: number } = $props();
  const bins = $derived(activityHeatmap(timeline, duration, seconds));
  const activityKinds = markerKinds.filter(kind => kind !== "bookmark");
  const total = $derived(bins.reduce((count, bin) => count + bin.count, 0));
  const cellRows = $derived(cells > 0 && duration > 0 ? Array.from({ length: cells }, (_, idx) => {
    const start = idx * duration / cells, end = (idx + 1) * duration / cells;
    const inside = bins.filter(bin => bin.start < end && bin.end > start);
    const count = inside.reduce((sum, bin) => sum + bin.count, 0);
    return { start, end, count, passed: start < time, kinds: activityKinds.flatMap(kind => { const total = inside.reduce((sum, bin) => sum + (bin.kinds[kind] ?? 0), 0); return total ? [`${markerName(kind, russian)}: ${total}`] : []; }) };
  }) : []);
  const label = $derived((russian ? "Активность прослушивания" : "Listening activity") + (total ? ` · ${total}` : ""));
</script>

{#if cells > 0}
<div class="activity-cells" role="img" aria-label={label}>
  {#each cellRows as cell (cell.start)}<span class:passed={cell.passed} class:active={cell.count > 0} title={cell.count ? `${formatTime(cell.start)}-${formatTime(cell.end)} · ${cell.kinds.join(" · ")}` : undefined}></span>{/each}
</div>
{:else}
<svg class="activity-heatmap" viewBox={`0 0 1000 ${activityKinds.length * 5}`} preserveAspectRatio="none" role="img" aria-label={label}>
  <title>{label}</title>
  {#each bins as bin (bin.start)}
    <g>
      <title>{formatTime(bin.start)}-{formatTime(bin.end)} · {activityKinds.filter(kind => bin.kinds[kind]).map(kind => `${markerName(kind, russian)}: ${bin.kinds[kind]}`).join(" · ")}{bin.labels.length ? " · " + bin.labels.join("; ") : ""}</title>
      {#each activityKinds as kind, idx (kind)}
        {#if bin.kinds[kind]}<rect data-marker-kind={kind} x={bin.start / duration * 1000} y={idx * 5} width={Math.max(8, (bin.end - bin.start) / duration * 1000)} height="4" style:fill={timelineMarkerColors[kind]} opacity={0.55 + bin.intensity * 0.45} />{/if}
      {/each}
    </g>
  {/each}
</svg>
{/if}

<style>
  .activity-cells { display: flex; gap: 2px; height: 10px; }
  .activity-cells span { flex: 1; min-width: 0; border-radius: 2px; background: var(--karatala-color-surface); }
  .activity-cells span.passed { background: color-mix(in srgb, var(--karatala-color-accent) 57%, var(--karatala-color-background)); }
  .activity-cells span.active { background: var(--karatala-color-accent); }
  .activity-heatmap { display: block; width: calc(100% - 14px); height: 18px; margin: 2px 7px 0; overflow: hidden; }
  /* Light page: faint bars of light colors disappear on white, so they keep full strength. */
  :global(:root[data-app-theme="light"]) .activity-heatmap rect { opacity: 1; }
</style>
