<script lang="ts">
  import type { Snippet } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiMiniPopup from "@karatala/ui-rachana/UiMiniPopup.svelte";
  import { iconPaths } from "./icon-paths";

  // The one Add popup of the Library tabs: a header with its name and the close cross, then the content. While the action runs (pending) a press outside does not close it; a failure stays inside it.
  let { label, bottomOffset, pending = false, open = $bindable(false), children }: { label: string; bottomOffset: number; pending?: boolean; open?: boolean; children: Snippet } = $props();
</script>

<div class="library-add" style:--add-offset={`${bottomOffset}px`}>
  <UiMiniPopup bind:open {label} title={label} {pending} width={300} side="top" viewportPadding={8}>
    {#snippet trigger(props)}
      <UiButton {...props} {label} variant="icon" tone="primary" shape="circle" size="large" path={iconPaths.plus} />
    {/snippet}
    <div class="library-add-body">{@render children()}</div>
  </UiMiniPopup>
</div>

<style>
  .library-add {
    position: fixed;
    z-index: 24;
    inset-inline-end: max(var(--app-page-inset), var(--app-safe-right), calc((100% - 1080px) / 2 + var(--app-page-inset)));
    inset-block-end: calc(var(--add-offset) + max(8px, var(--app-safe-bottom)) + 6px);
  }
  .library-add-body { display: grid; gap: var(--app-space-2); min-width: 0; }
  .library-add-body :global(> .ui-button) { width: 100%; }
  /* A failure stays inside the popup, under the link, instead of floating over the page. */
  .library-add-body :global(.app-notice.dialog-notice) { position: static; inset: auto; transform: none; width: auto; max-width: none; margin: 0; }
</style>
