<script lang="ts" generics="Value extends string">
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiSegmentedButton from "@karatala/ui-rachana/UiSegmentedButton.svelte";
  import UiSegmentedGroup from "@karatala/ui-rachana/UiSegmentedGroup.svelte";
  import { iconPaths, type IconName } from "./icon-paths";
  let { label, value, options, allLabel, iconOnly = false, size, onchange }: { label: string; value: readonly Value[]; options: readonly { value: Value; label: string; icon?: IconName; color?: string; fill?: string }[]; allLabel: string; iconOnly?: boolean; size?: number | "small" | "medium" | "large"; onchange: (value: Value[]) => void } = $props();
  /** color: the icon of a button that is not chosen. fill: the named theme color of a chosen button, with a white icon. */
  function optionColors(color?: string, fill?: string) {
    if (!color || !fill) return undefined;
    const surface = `var(--karatala-color-${fill})`;
    return `--ui-segment-text:color-mix(in srgb, ${color} var(--app-filter-text-share, 70%), var(--ui-segment-surface, var(--karatala-color-neutral)));--karatala-color-on-neutral:${color};--karatala-color-muted:${color};--ui-segment-active:${surface};--ui-segment-active-hover:color-mix(in srgb, ${surface}, #ffffff 12%);--karatala-color-accent:${surface};--karatala-color-on-accent:#ffffff`;
  }
</script>

<UiSegmentedGroup {label} class="is-compact" hover="color">
  <UiSegmentedButton {size} label={allLabel} text={allLabel} active={value.length === options.length} onclick={() => onchange(value.length === options.length ? [] : options.map(option => option.value))} />
  {#if iconOnly}
    {#each options as option (option.value)}
      <UiSegmentedButton {size} label={option.label} text={option.label} path={option.icon ? iconPaths[option.icon] : undefined} style={optionColors(option.color, option.fill)} labelMode="icons" active={value.includes(option.value)} onclick={() => onchange(value.includes(option.value) ? value.filter(item => item !== option.value) : [...value, option.value])} />
    {/each}
  {:else}
    {#each options as option (option.value)}
      <UiCheckboxButton compact label={option.label} path={option.icon ? iconPaths[option.icon] : undefined} style={optionColors(option.color, option.fill)} checked={value.includes(option.value)} onchange={checked => onchange(checked ? [...value, option.value] : value.filter(item => item !== option.value))} />
    {/each}
  {/if}
</UiSegmentedGroup>
