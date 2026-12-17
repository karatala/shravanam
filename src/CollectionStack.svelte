<script lang="ts">
  import type { Snippet } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import { collectionStackStyle } from "./collection-stack";
  let { count, countLabel, open = false, ontoggle, children }: { count?: number; countLabel?: string; open?: boolean; ontoggle?: () => void; children: Snippet } = $props();
</script>

<!-- Sheets behind the content show that it is a collection, not one recording. The style is a device-local choice in General settings. With ontoggle the count badge is a button that shows or hides the recordings of the collection, in both styles. -->
<div class="collection-stack" class:fan={$collectionStackStyle === "fan"}>
  {#if count !== undefined && ontoggle}<UiButton tone="primary" class="stack-count" active={open} aria-expanded={open} label={countLabel ?? String(count)} text={String(count)} onclick={ontoggle} />
  {:else if count !== undefined && $collectionStackStyle === "badge"}<span class="stack-count" role="img" aria-label={countLabel ?? String(count)}>{count}</span>{/if}
  {@render children()}
</div>

<style>
  /* Stack style: two offset sheets, the middle one lighter and the back one darker. */
  .collection-stack { position: relative; isolation: isolate; min-width: 0; padding: 0 12px 12px 0; }
  .collection-stack::before, .collection-stack::after { content: ""; position: absolute; z-index: -1; border-radius: 12px; pointer-events: none; }
  .collection-stack::before { inset: 12px 0 0 12px; background: color-mix(in srgb, var(--ui-accent) 30%, var(--ui-canvas)); }
  .collection-stack::after { inset: 6px 6px 6px 6px; background: color-mix(in srgb, var(--ui-accent) 55%, var(--ui-canvas)); }
  /* The turn angle comes from the card width, so the sheet corners move about 5px on a narrow and on a wide card. */
  .fan { padding: 6px; container-type: inline-size; }
  .fan::before { inset: 6px; rotate: atan2(-10px, 100cqi); translate: -2px 2px; background: color-mix(in srgb, var(--ui-accent) 28%, var(--ui-canvas)); }
  .fan::after { display: block; inset: 6px; rotate: atan2(7px, 100cqi); translate: 2px 3px; background: color-mix(in srgb, var(--ui-accent) 55%, var(--ui-canvas)); }
  .stack-count { position: absolute; z-index: 2; inset-block-end: 18px; inset-inline-end: 18px; display: grid; place-items: center; min-width: 22px; height: 22px; padding: 0 5px; box-sizing: border-box; border: none; border-radius: 11px; background: var(--ui-accent); color: var(--ui-canvas); font: inherit; font-size: var(--ui-font-small); font-weight: 700; font-variant-numeric: tabular-nums; pointer-events: none; }
  .fan .stack-count { inset-block-end: 12px; inset-inline-end: 12px; }
  .collection-stack > :global(button.stack-count) { position: absolute; z-index: 2; inset-block-end: 18px; inset-inline-end: 18px; min-width: 28px; height: 24px; padding: 0 6px; border-radius: 12px; font-size: var(--ui-font-small); font-weight: 700; font-variant-numeric: tabular-nums; }
  .fan > :global(button.stack-count) { inset-block-end: 12px; inset-inline-end: 12px; }
</style>
