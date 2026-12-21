<script lang="ts">
  import { activityHeatmap, markerKinds, markerName } from "./timeline";
  import { timelineMarkerColors } from "./timeline-colors";
  import { formatTime } from "./playback";
  import type { SleepTimelineMarker } from "./sleep";
  let { timeline, duration, seconds, russian }: { timeline: SleepTimelineMarker[]; duration: number; seconds: number; russian: boolean } = $props();
  const bins = $derived(activityHeatmap(timeline, duration, seconds));
  const activityKinds = markerKinds.filter(kind => kind !== "bookmark");
  const total = $derived(bins.reduce((count, bin) => count + bin.count, 0));
  const label = $derived((russian ? "Активность прослушивания" : "Listening activity") + (total ? ` · ${total}` : ""));
</script>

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

<style>
  .activity-heatmap { display: block; width: calc(100% - 14px); height: 18px; margin: 2px 7px 0; overflow: hidden; }
  /* Light page: faint bars of light colors disappear on white, so they keep full strength. */
  :global(:root[data-app-theme="light"]) .activity-heatmap rect { opacity: 1; }
</style>
