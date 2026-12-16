<script lang="ts">
  import type { Snippet } from "svelte";
  import { collectionStackStyle } from "./collection-stack";
  let { count, countLabel, children }: { count?: number; countLabel?: string; children: Snippet } = $props();
</script>

<!-- Sheets behind the content show that it is a collection, not one recording. The style is a device-local choice in General settings. -->
<div class="collection-stack" class:fan={$collectionStackStyle === "fan"}>
  {#if count !== undefined && $collectionStackStyle === "badge"}<span class="stack-count" role="img" aria-label={countLabel ?? String(count)}>{count}</span>{/if}
  {@render children()}
</div>

<style>
  .collection-stack { position: relative; isolation: isolate; min-width: 0; padding: 0 6px 6px 0; }
  .collection-stack::before, .collection-stack::after { content: ""; position: absolute; z-index: -1; border-radius: 12px; pointer-events: none; }
  .collection-stack::before { inset: 6px 0 0 6px; background: color-mix(in srgb, var(--ui-accent) 30%, var(--ui-canvas)); }
  .collection-stack::after { display: none; }
  .fan { padding: 6px; }
  .fan::before { inset: 6px; rotate: -3deg; background: color-mix(in srgb, var(--ui-accent) 28%, var(--ui-canvas)); }
  .fan::after { display: block; inset: 6px; rotate: 2deg; background: color-mix(in srgb, var(--ui-accent) 55%, var(--ui-canvas)); }
  .stack-count { position: absolute; z-index: 2; inset-block-start: 2px; inset-inline-start: 2px; display: grid; place-items: center; min-width: 22px; height: 22px; padding: 0 5px; box-sizing: border-box; border-radius: 11px; background: var(--ui-accent); color: var(--ui-canvas); font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums; pointer-events: none; }
</style>
