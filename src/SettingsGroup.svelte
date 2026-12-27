<script lang="ts">
  import type { Snippet } from "svelte";
  /** One group of a settings section: a muted heading with optional help and actions, then the rows on one surface without borders. */
  let { title = "", help, actions, children, class: className = "" }: { title?: string; help?: Snippet; actions?: Snippet; children: Snippet; class?: string } = $props();
</script>

<section class="settings-group {className}" aria-label={title || undefined}>
  {#if title || help || actions}<div class="settings-group-head"><h3>{title}</h3>{@render help?.()}<span class="spacer"></span>{@render actions?.()}</div>{/if}
  <div class="settings-card">{@render children()}</div>
</section>

<style>
  .settings-group { display: grid; gap: var(--app-space-1); min-width: 0; }
  .settings-group-head { display: flex; align-items: center; flex-wrap: wrap; gap: var(--app-space-1) var(--app-space-2); min-height: 26px; padding-inline: var(--app-space-1); }
  .settings-group-head h3 { margin: 0; font-size: var(--ui-font-small); font-weight: 600; letter-spacing: .03em; text-transform: uppercase; color: var(--karatala-color-muted); }
  .spacer { flex: 1; }
  .settings-card { display: grid; gap: var(--app-space-2); min-width: 0; padding: var(--app-space-2) var(--app-space-2); border-radius: var(--app-radius-panel); background: var(--karatala-color-surface); }
  .settings-card:empty { display: none; }
</style>
