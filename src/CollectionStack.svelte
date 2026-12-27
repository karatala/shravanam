<script lang="ts">
  import type { Snippet } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  let { count, countLabel, open = false, ontoggle, children }: { count?: number; countLabel?: string; open?: boolean; ontoggle?: () => void; children: Snippet } = $props();
</script>

<!-- Sheets behind the content show that it is a collection, not one recording. An open collection is flat. With ontoggle the count badge is a button that shows or hides the recordings of the collection. -->
<div class="collection-stack" class:flat={open}>
  {#if count !== undefined && ontoggle}<span class="stack-count-slot"><UiButton tone="primary" class="stack-count-button" active={open} aria-expanded={open} label={countLabel ?? String(count)} text={String(count)} onclick={ontoggle} /></span>
  {:else if count !== undefined}<span class="stack-count" role="img" aria-label={countLabel ?? String(count)}>{count}</span>{/if}
  {@render children()}
</div>

<style>
  /* Two sheets under the front card, as a deck seen from the front: the front card has the full width, each lower sheet is narrower on both sides. The middle one is lighter, the back one darker. */
  .collection-stack { position: relative; isolation: isolate; min-width: 0; padding: 0 0 var(--app-space-3); }
  .collection-stack::before, .collection-stack::after { content: ""; position: absolute; z-index: -1; border-radius: var(--app-radius-panel); pointer-events: none; }
  .collection-stack::before { inset: 12px 24px 0; background: color-mix(in srgb, var(--karatala-color-focus) 30%, var(--karatala-color-background)); }
  .collection-stack::after { inset: 6px 12px 6px; background: color-mix(in srgb, var(--karatala-color-focus) 55%, var(--karatala-color-background)); }
  /* The count sits inside the front card, centered under the 28 px menu button: 8 px of the card padding from its edges. The last text of the card keeps clear of it. */
  .collection-stack:has(> .stack-count, > .stack-count-slot) :global(.recording-card > :is(.text-row, :is(.title-copy, .card-footer, .card-content):last-child)) { padding-inline-end: calc(var(--karatala-control-small) + var(--app-space-3)); }
  .stack-count { position: absolute; z-index: 2; inset-block-end: 20px; inset-inline-end: 8px; display: grid; place-items: center; min-width: 28px; height: var(--karatala-control-small); padding: 0 var(--app-space-1); box-sizing: border-box; border: none; border-radius: var(--app-radius-panel); background: var(--karatala-color-accent); color: var(--karatala-color-on-accent); font: inherit; font-size: var(--ui-font-small); font-weight: 600; font-variant-numeric: tabular-nums; pointer-events: none; }
  /* The slot holds the position, so the standard hover rise of the button inside it does not move it. */
  .stack-count-slot { position: absolute; z-index: 2; inset-block-end: 20px; inset-inline-end: 8px; display: flex; }
  .stack-count-slot :global(.stack-count-button) { min-width: 28px; height: var(--karatala-control-small); padding: 0 var(--app-space-1); border-radius: var(--app-radius-panel); font-size: var(--ui-font-small); font-weight: 600; font-variant-numeric: tabular-nums; }
  /* An open collection is flat: no sheets behind it, because its recordings follow on the panel below. */
  .collection-stack.flat { padding: 0; }
  .collection-stack.flat::before, .collection-stack.flat::after { display: none; }
  .flat .stack-count-slot, .flat .stack-count { inset-block-end: 8px; inset-inline-end: 8px; }
</style>
