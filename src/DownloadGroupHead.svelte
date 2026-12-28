<script lang="ts">
  import type { Snippet } from "svelte";

  /** The heading of one group of the Downloads page (Downloading, In queue, Downloaded): the caption, the count and optional actions at the right, as the list heads of Settings. */
  let { caption, count, actions }: { caption: string; count: number; actions?: Snippet } = $props();
</script>

<div class="group-head"><h3 class="caption">{caption}</h3><span class="count">{count}</span><span class="spacer"></span>{@render actions?.()}</div>

<style>
  .group-head { display: flex; align-items: center; gap: var(--app-space-2); min-height: var(--karatala-control-medium); margin-block: var(--app-space-3) var(--app-space-1); }
  .caption { margin: 0; color: var(--karatala-color-muted); font-size: var(--ui-font-small); font-weight: 600; }
  .count { color: var(--karatala-color-muted); font-size: var(--ui-font-small); font-variant-numeric: tabular-nums; }
  .spacer { flex: 1; }
</style>
