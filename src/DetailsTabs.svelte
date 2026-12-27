<script lang="ts">
  import UiSegmentedGroup from "@karatala/ui/UiSegmentedGroup.svelte";
  import UiSegmentedButton from "@karatala/ui/UiSegmentedButton.svelte";
  import { iconPaths } from "./icon-paths";
  import { detailsCountText, detailsTabIcons, detailsTabNames, type DetailsOption, type DetailsTab } from "./details-tabs";

  /** The one row of recording details tabs under the Player: an icon and a count in each segment, the full name and count in the tooltip and the accessible name. An empty tab has a muted icon and a dashed outline and still opens. */
  let { russian, options, value, onchange }: { russian: boolean; options: DetailsOption[]; value: DetailsTab | undefined; onchange: (value: DetailsTab) => void } = $props();
  const name = (tab: DetailsTab) => detailsTabNames[tab][russian ? 1 : 0];
</script>

<UiSegmentedGroup class="details-tabs" label={russian ? "Подробности записи" : "Recording details"} hover="color">
  {#each options as option (option.value)}
    {@const label = option.count === undefined ? name(option.value) : `${name(option.value)}: ${option.count}`}
    <UiSegmentedButton size="medium" fillWidth {label} title={label} text={detailsCountText(option.count) || undefined} path={iconPaths[detailsTabIcons[option.value]]} class={option.empty ? "is-empty-tab" : ""} active={value === option.value} onclick={() => onchange(option.value)} />
  {/each}
</UiSegmentedGroup>

<style>
  :global(.details-tabs) { display: flex; width: 100%; }
  :global(.details-tabs .ui-segmented-button) { padding-inline: var(--app-space-half) !important; gap: var(--app-space-half) !important; font-variant-numeric: tabular-nums; font-size: var(--ui-font-small); }
  /* An empty tab: a muted icon and a dashed outline inside the segment (owner choice of 2026-12-27, mockup "Вкладки под плеером"). */
  :global(.details-tabs .is-empty-tab:not([aria-pressed="true"])) { outline: 1px dashed color-mix(in srgb, var(--karatala-color-muted) 60%, transparent); outline-offset: -4px; }
  :global(.details-tabs .is-empty-tab:not([aria-pressed="true"]) svg) { opacity: .45; }
</style>
