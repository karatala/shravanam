<script lang="ts">
  import type { Snippet } from "svelte";
  import InlineSpinner from "./InlineSpinner.svelte";

  // Shows the shared spinner in place of the button content while a long operation runs. The button keeps its size.
  let { busy, label, children }: { busy: boolean; label: string; children: Snippet } = $props();
</script>

<span class="busy-button" class:is-busy={busy}>{@render children()}{#if busy}<InlineSpinner class="busy-button-spinner" delay={false} {label} />{/if}</span>

<style>
  .busy-button { position: relative; display: inline-flex; max-width: 100%; }
  .is-busy :global(.ui-button > *) { visibility: hidden; }
  .busy-button :global(.busy-button-spinner) { position: absolute; inset: 0; margin: auto; pointer-events: none; }
</style>
