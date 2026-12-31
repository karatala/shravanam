<script lang="ts">
  import UiSegmentedGroup from "@karatala/ui/UiSegmentedGroup.svelte";
  import UiSegmentedButton from "@karatala/ui/UiSegmentedButton.svelte";
  import { detailsCountText, detailsTabNames, type DetailsOption, type DetailsTab } from "./details-tabs";

  /**
   * The text tabs of recording details under the Player controls (owner choice of 2026-12-28, option 3 "One page"): Markers with its count, Text, Description and FX (owner notes of 2026-12-28).
   * The approved plain segmented group shows them (owner request of 2026-12-28: a simple group): no surface, the chosen tab has the accent text and an accent line at its bottom (indicator="line", owner request of 2026-12-28). An empty tab has muted text and still opens.
   */
  let { russian, options, value, onchange }: { russian: boolean; options: DetailsOption[]; value: DetailsTab | undefined; onchange: (value: DetailsTab) => void } = $props();
  const name = (tab: DetailsTab) => detailsTabNames[tab][russian ? 1 : 0];
</script>

<UiSegmentedGroup class="details-tabs" label={russian ? "Подробности записи" : "Recording details"} appearance="plain" hover="color" indicator="line">
  {#each options as option (option.value)}
    {@const count = detailsCountText(option.count)}
    {@const label = option.count === undefined ? name(option.value) : `${name(option.value)}: ${option.count}`}
    <UiSegmentedButton size="medium" fillWidth {label} title={label} text={count ? `${name(option.value)} ${count}` : name(option.value)} class={option.empty ? "is-empty-tab" : ""} active={value === option.value} onclick={() => onchange(option.value)} />
  {/each}
</UiSegmentedGroup>

<style>
  :global(.details-tabs.details-tabs.details-tabs) { display: flex; flex: 1 1 auto; width: 100%; min-width: 0; }
  /* Widths follow the names, so "Описание" keeps its full name on one line on a 360 px phone with the five tabs, a count of three digits, the search button and the More button (2026-12-29).
     The small padding is the least space; extra width of a wider screen goes to the tabs equally. */
  :global(.details-tabs .ui-segmented-button.ui-segmented-button.ui-segmented-button.is-fill-width) { flex: 1 1 auto; min-width: max-content; white-space: nowrap; padding-inline: var(--app-space-1); font-variant-numeric: tabular-nums; }
  /* A phone at the 150 percent scale: smaller side padding keeps the last tab away from the search button. */
  @container (max-width: 280px) { :global(.details-tabs .ui-segmented-button.ui-segmented-button.ui-segmented-button.is-fill-width) { padding-inline: var(--app-space-half); } }
  /* A 360 px phone at the 150 percent scale: the names do not fit, so they are smaller and the row scrolls sideways instead of going under the search button. */
  @container (max-width: 240px) {
    :global(.details-tabs.details-tabs.details-tabs) { overflow: auto hidden; scrollbar-width: none; }
    :global(.details-tabs .ui-segmented-button.ui-segmented-button.ui-segmented-button.is-fill-width) { font-size: var(--ui-font-small); }
  }
  :global(.details-tabs .is-empty-tab:not([aria-pressed="true"])) { color: var(--karatala-color-muted); }
  /* A tab under the mouse gets the full text color, as a text toggle (shared button kinds): no surface, no glow, no rise. */
  :global(.details-tabs .ui-segmented-button.ui-segmented-button.ui-segmented-button:not([aria-pressed="true"]):hover:where([data-ui-hover="true"] *)) { color: var(--karatala-color-text); }
  :global(.details-tabs .ui-segmented-button.ui-segmented-button.ui-segmented-button[aria-pressed="true"]:hover:where([data-ui-hover="true"] *)) { color: color-mix(in srgb, var(--karatala-color-focus) 60%, var(--karatala-color-text)); }
</style>
