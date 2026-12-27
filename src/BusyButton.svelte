<script lang="ts">
  import type { Snippet } from "svelte";
  import InlineSpinner from "./InlineSpinner.svelte";

  // Shows the shared spinner in place of the button content while a long operation runs. The button keeps its size and its own surface:
  // the caller disables it while busy, but a busy button is working, so it must not look like a dark disabled hole. The spinner is accent on a neutral button and on-accent on a primary one.
  let { busy, label, children }: { busy: boolean; label: string; children: Snippet } = $props();
</script>

<span class="busy-button" class:is-busy={busy}>{@render children()}{#if busy}<InlineSpinner class="busy-button-spinner" delay={false} tone="current" {label} />{/if}</span>

<style>
  .busy-button { position: relative; display: inline-flex; max-width: 100%; }
  .is-busy :global(.ui-button > *) { visibility: hidden; }
  .busy-button :global(.busy-button-spinner) { position: absolute; inset: 0; margin: auto; pointer-events: none; color: var(--karatala-color-accent); }
  .is-busy :global(.ui-button:disabled) { --karatala-color-disabled: var(--karatala-color-neutral); }
  .is-busy :global(.ui-button.is-primary:disabled) { --karatala-color-disabled: var(--karatala-color-accent); }
  .is-busy:has(:global(.ui-button.is-primary)) :global(.busy-button-spinner) { color: var(--karatala-color-on-accent); }
  .is-busy :global(.ui-button-ghost:disabled), .is-busy :global(.ui-icon-button-ghost:disabled) { opacity: 1; }
</style>
