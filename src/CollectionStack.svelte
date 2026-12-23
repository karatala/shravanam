<script lang="ts">
  import type { Snippet } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import { collectionStackStyle } from "./collection-stack";
  let { count, countLabel, open = false, ontoggle, children }: { count?: number; countLabel?: string; open?: boolean; ontoggle?: () => void; children: Snippet } = $props();
</script>

<!-- Sheets behind the content show that it is a collection, not one recording. The style is a device-local choice in General settings. An open collection is flat. With ontoggle the count badge is a button that shows or hides the recordings of the collection, in both styles. -->
<div class="collection-stack" class:fan={$collectionStackStyle === "fan"} class:flat={open}>
  {#if count !== undefined && ontoggle}<span class="stack-count-slot"><UiButton tone="primary" class="stack-count-button" active={open} aria-expanded={open} label={countLabel ?? String(count)} text={String(count)} onclick={ontoggle} /></span>
  {:else if count !== undefined && $collectionStackStyle === "badge"}<span class="stack-count" role="img" aria-label={countLabel ?? String(count)}>{count}</span>{/if}
  {@render children()}
</div>

<style>
  /* Stack style: two offset sheets, the middle one lighter and the back one darker. */
  .collection-stack { position: relative; isolation: isolate; min-width: 0; padding: 0 12px 12px 0; }
  .collection-stack::before, .collection-stack::after { content: ""; position: absolute; z-index: -1; border-radius: 12px; pointer-events: none; }
  .collection-stack::before { inset: 12px 0 0 12px; background: color-mix(in srgb, var(--karatala-color-focus) 30%, var(--karatala-color-background)); }
  .collection-stack::after { inset: 6px 6px 6px 6px; background: color-mix(in srgb, var(--karatala-color-focus) 55%, var(--karatala-color-background)); }
  /* The turn angle comes from the card width, so the sheet corners move about 5px on a narrow and on a wide card. */
  .fan { padding: 6px; container-type: inline-size; }
  .fan::before { inset: 6px; rotate: atan2(-10px, 100cqi); translate: -2px 2px; background: color-mix(in srgb, var(--karatala-color-focus) 28%, var(--karatala-color-background)); }
  .fan::after { display: block; inset: 6px; rotate: atan2(7px, 100cqi); translate: 2px 3px; background: color-mix(in srgb, var(--karatala-color-focus) 55%, var(--karatala-color-background)); }
  /* The count sits inside the front card, centered under the 28 px menu button: 8 px of the card padding from its edges. The last text of the card keeps clear of it. */
  .collection-stack:has(> .stack-count, > .stack-count-slot) :global(.recording-card > :is(.text-row, :is(.title-copy, .card-footer, .card-content):last-child)) { padding-inline-end: 34px; }
  .stack-count { position: absolute; z-index: 2; inset-block-end: 20px; inset-inline-end: 20px; display: grid; place-items: center; min-width: 28px; height: 24px; padding: 0 3px; box-sizing: border-box; border: none; border-radius: 12px; background: var(--karatala-color-accent); color: var(--karatala-color-on-accent); font: inherit; font-size: var(--ui-font-small); font-weight: 700; font-variant-numeric: tabular-nums; pointer-events: none; }
  .fan .stack-count { inset-block-end: 14px; inset-inline-end: 14px; }
  /* The slot holds the position, so the standard hover rise of the button inside it does not move it. */
  .stack-count-slot { position: absolute; z-index: 2; inset-block-end: 20px; inset-inline-end: 20px; display: flex; }
  .stack-count-slot :global(.stack-count-button) { min-width: 28px; height: 24px; padding: 0 3px; border-radius: 12px; font-size: var(--ui-font-small); font-weight: 700; font-variant-numeric: tabular-nums; }
  .fan .stack-count-slot { inset-block-end: 14px; inset-inline-end: 14px; }
  /* An open collection is flat: no sheets behind it, because its recordings follow on the panel below. */
  .collection-stack.flat { padding: 0; }
  .collection-stack.flat::before, .collection-stack.flat::after { display: none; }
  .flat .stack-count-slot, .flat .stack-count { inset-block-end: 8px; inset-inline-end: 8px; }
</style>
