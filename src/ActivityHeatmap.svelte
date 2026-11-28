<script lang="ts">
  import { activityHeatmap, markerKinds, markerName } from "./timeline";
  import { formatTime } from "./playback";
  import type { SleepTimelineMarker } from "./sleep";
  let { timeline, duration, seconds, russian }: { timeline: SleepTimelineMarker[]; duration: number; seconds: number; russian: boolean } = $props();
  const bins = $derived(activityHeatmap(timeline, duration, seconds));
  const total = $derived(bins.reduce((count, bin) => count + bin.count, 0));
  const label = $derived((russian ? "Активность прослушивания" : "Listening activity") + (total ? ` · ${total}` : ""));
</script>

<svg class="activity-heatmap" viewBox="0 0 1000 8" preserveAspectRatio="none" role="img" aria-label={label}>
  <title>{label}</title>
  {#each bins as bin (bin.start)}
    <rect x={bin.start / duration * 1000} y="0" width={Math.max(1, (bin.end - bin.start) / duration * 1000)} height="8" opacity={0.15 + bin.intensity * 0.75}>
      <title>{formatTime(bin.start)}-{formatTime(bin.end)} · {markerKinds.filter(kind => bin.kinds[kind]).map(kind => `${markerName(kind, russian)}: ${bin.kinds[kind]}`).join(" · ")}{bin.labels.length ? " · " + bin.labels.join("; ") : ""}</title>
    </rect>
  {/each}
</svg>

<style>
  .activity-heatmap { display: block; width: calc(100% - 14px); height: 6px; margin: 0 7px; overflow: hidden; fill: var(--ui-accent); }
</style>
