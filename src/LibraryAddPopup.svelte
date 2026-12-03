<script lang="ts">
  import type { Snippet } from "svelte";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiMiniPopup from "@karatala/ui-rachana/UiMiniPopup.svelte";
  import { iconPaths } from "./icon-paths";

  let { label, bottomOffset, open = $bindable(false), children }: { label: string; bottomOffset: number; open?: boolean; children: Snippet } = $props();
</script>

<div class="library-add" style:--add-offset={`${bottomOffset}px`}>
  <UiMiniPopup bind:open {label} width={330} side="top" viewportPadding={8}>
    {#snippet trigger(props)}
      <UiButton {...props} {label} variant="icon" tone="primary" shape="circle" size={36} iconSize={22} path={iconPaths.plus} />
    {/snippet}
    {@render children()}
  </UiMiniPopup>
</div>

<style>
  .library-add {
    position: fixed;
    z-index: 24;
    inset-inline-end: max(var(--app-page-inset), var(--app-safe-right), calc((100% - 1080px) / 2 + var(--app-page-inset)));
    inset-block-end: calc(var(--add-offset) + max(8px, var(--app-safe-bottom)) + 6px);
  }
</style>
