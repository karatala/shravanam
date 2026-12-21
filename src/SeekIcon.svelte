<script lang="ts">
  /** Step icon in the style of mdi:rewind-15: the filled arrow band of that icon over the top and the step seconds under it. Back turns left; forward is the mirror image and turns right. Any number fits: longer numbers get a smaller font. */
  let { seconds, forward = false, size = 24 }: { seconds: number; forward?: boolean; size?: number } = $props();
  const label = $derived(String(Math.round(seconds)));
  const fontSize = $derived(label.length <= 2 ? 10.5 : label.length === 3 ? 8 : 6.5);
  /** The arrow part of mdiRewind15 (Material Design Icons, Apache-2.0), without its drawn digits. */
  const arrow = "M12.5 3C17.15 3 21.08 6.03 22.47 10.22L20.1 11C19.05 7.81 16.04 5.5 12.5 5.5C10.54 5.5 8.77 6.22 7.38 7.38L10 10H3V3L5.6 5.6C7.45 4 9.85 3 12.5 3Z";
</script>

<svg class="seek-icon" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
  <path d={arrow} fill="currentColor" transform={forward ? "matrix(-1 0 0 1 24 0)" : undefined} />
  <text x={forward ? 11.5 : 12.5} y="22" text-anchor="middle" font-size={fontSize} font-weight="700" fill="currentColor">{label}</text>
</svg>

<style>
  .seek-icon { display: block; overflow: visible; font-variant-numeric: tabular-nums; }
</style>
