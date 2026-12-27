<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";

  /** The round main action of a page or tab at the lower right, above the mini player and the system bar. It has the place and size of the Library Add button. */
  let { label, path, bottomOffset, disabled = false, onclick }: { label: string; path: string; bottomOffset: number; disabled?: boolean; onclick: () => unknown } = $props();
</script>

<div class="floating-action" style:--action-offset={`${bottomOffset}px`}>
  <UiButton {label} title={label} variant="icon" tone="primary" shape="circle" size={36} iconSize={22} {path} {disabled} onclick={() => onclick()} />
</div>

<style>
  .floating-action {
    position: fixed;
    z-index: 24;
    inset-inline-end: max(var(--app-page-inset), var(--app-safe-right), calc((100% - 1080px) / 2 + var(--app-page-inset)));
    inset-block-end: calc(var(--action-offset) + max(8px, var(--app-safe-bottom)) + 6px);
  }
</style>
