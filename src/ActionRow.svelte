<script lang="ts" module>
  export type RowAction = { label: string; path: string; run: () => void; iconOnly?: boolean; active?: boolean };
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  /**
   * The one row above the content of a details tab (owner choice of 2026-12-29, variant 1 "the pencil changes the row"): the view row without the pencil, the edit row with it, never both.
   * start holds a control of the tab before the buttons (the track list of Text, Comments of Description). The buttons have the standard medium size; an icon-only action has its name in the tooltip.
   * end holds the icons at the right (Undo, Redo). While the tab works, disabled dims the buttons and the row keeps its place. An empty row is not drawn.
   */
  let { items, start, end, label, disabled = false }: { items: readonly RowAction[]; start?: Snippet; end?: Snippet; label: string; disabled?: boolean } = $props();
</script>

{#if items.length || start || end}<div class="action-row" role="toolbar" aria-label={label}>{@render start?.()}{#each items as item (item.label)}<UiButton size="medium" label={item.label} text={item.iconOnly ? undefined : item.label} variant={item.iconOnly ? "icon" : undefined} path={item.path} active={item.active} {disabled} onclick={item.run} />{/each}{#if end}<span class="row-end">{@render end()}</span>{/if}</div>{/if}

<style>
  /* A row of its own also inside a wrapping flex toolbar. */
  .action-row { flex: 1 0 100%; box-sizing: border-box; display: flex; align-items: center; gap: var(--app-space-1); min-width: 0; max-width: 100%; min-height: 32px; margin-block: var(--app-space-1); overflow-x: auto; scrollbar-width: none; animation: app-appear var(--app-motion) var(--app-motion-ease); }
  .action-row > :global(*) { flex: none; }
  .row-end { display: flex; gap: var(--app-space-1); margin-inline-start: auto; }
</style>
