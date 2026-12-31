<script lang="ts" generics="Value extends string">
  import UiSegmentedGroup from "@karatala/ui/UiSegmentedGroup.svelte";
  import UiSegmentedButton from "@karatala/ui/UiSegmentedButton.svelte";

  /**
   * A simple group of text tabs with a line under the chosen tab, as the recording details tabs (DetailsTabsBar, owner request of 2026-12-28).
   * The tabs of an open playlist or channel (Recordings, Description, Note) use it. An empty tab has muted text and still opens.
   */
  let { label, options, value, onchange }: { label: string; options: readonly { value: Value; label: string; empty?: boolean }[]; value: Value; onchange: (value: Value) => void } = $props();
</script>

<UiSegmentedGroup class="text-tabs" {label} appearance="plain" hover="color" indicator="line">
  {#each options as option (option.value)}
    <UiSegmentedButton size="medium" fillWidth label={option.label} title={option.label} text={option.label} class={option.empty ? "is-empty-tab" : ""} active={value === option.value} onclick={() => onchange(option.value)} />
  {/each}
</UiSegmentedGroup>

<style>
  :global(.text-tabs.text-tabs.text-tabs) { display: flex; flex: 1 1 auto; width: 100%; min-width: 0; }
  :global(.text-tabs .ui-segmented-button.ui-segmented-button.ui-segmented-button.is-fill-width) { flex: 1 1 auto; min-width: 0; padding-inline: var(--app-space-2); }
  :global(.text-tabs .is-empty-tab:not([aria-pressed="true"])) { color: var(--karatala-color-muted); }
  :global(.text-tabs .ui-segmented-button.ui-segmented-button.ui-segmented-button:not([aria-pressed="true"]):hover:where([data-ui-hover="true"] *)) { color: var(--karatala-color-text); }
  :global(.text-tabs .ui-segmented-button.ui-segmented-button.ui-segmented-button[aria-pressed="true"]:hover:where([data-ui-hover="true"] *)) { color: color-mix(in srgb, var(--karatala-color-focus) 60%, var(--karatala-color-text)); }
</style>
