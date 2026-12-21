<script lang="ts">
  /** Step icon: a half-circle arrow with the step seconds inside, under the arrow. Back turns left; forward is the mirror image and turns right. Any number fits: longer numbers get a smaller font. */
  let { seconds, forward = false, size = 24 }: { seconds: number; forward?: boolean; size?: number } = $props();
  const label = $derived(String(Math.round(seconds)));
  const fontSize = $derived(label.length <= 2 ? 9.5 : label.length === 3 ? 7.5 : 6);
</script>

<svg class="seek-icon" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
  <g transform={forward ? "matrix(-1 0 0 1 24 0)" : undefined}>
    <path d="M20.5 12.5A8.5 8.5 0 0 0 3.5 12.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    <path d="M1 10.8H6L3.5 14.8Z" fill="currentColor" />
  </g>
  <text x="12" y="20" text-anchor="middle" font-size={fontSize} font-weight="700" fill="currentColor">{label}</text>
</svg>

<style>
  .seek-icon { display: block; overflow: visible; font-variant-numeric: tabular-nums; }
</style>
