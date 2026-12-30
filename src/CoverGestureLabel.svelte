<script lang="ts">
  let { label }: { label: { text: string; left: number; top: number } | null } = $props();
  /** In the body the label does not depend on the layout of the Player. */
  function toBody(node: HTMLElement) { document.body.append(node); return { destroy() { node.remove(); } }; }
</script>

{#if label}<div class="cover-gesture" use:toBody role="status" style:left={`${label.left}px`} style:top={`${label.top}px`}>{label.text}</div>{/if}

<style>
  .cover-gesture { position: fixed; z-index: 21; transform: translate(-50%, -50%); padding: var(--app-space-1) var(--app-space-3); border-radius: 999px; background: rgb(0 0 0 / 70%); color: #fff; font-size: 16px; font-variant-numeric: tabular-nums; white-space: nowrap; pointer-events: none; }
</style>
