<script lang="ts" generics="Value extends string">
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiSegmentedButton from "@karatala/ui-rachana/UiSegmentedButton.svelte";
  import UiSegmentedGroup from "@karatala/ui-rachana/UiSegmentedGroup.svelte";
  import { iconPaths, type IconName } from "./icon-paths";
  let { label, value, options, allLabel, allIcon = "library", iconOnly = false, allText = false, size, onchange }: { label: string; value: readonly Value[]; options: readonly { value: Value; label: string; icon?: IconName; color?: string }[]; allLabel: string; allIcon?: IconName; iconOnly?: boolean; allText?: boolean; size?: number; onchange: (value: Value[]) => void } = $props();
  function optionColors(color?: string) {
    if (!color) return undefined;
    return `--ui-segment-text:color-mix(in srgb, ${color} 70%, var(--ui-segment-surface));--ui-control-hover-text:${color};--ui-text-muted:${color};--ui-on-accent:${color};--ui-segment-active:color-mix(in srgb, ${color} 24%, var(--ui-segment-surface));--ui-segment-active-hover:color-mix(in srgb, ${color} 34%, var(--ui-segment-surface))`;
  }
</script>

<UiSegmentedGroup {label} class="is-compact">
  {#if iconOnly}
    <UiSegmentedButton {size} label={allLabel} text={allLabel} path={allText ? undefined : iconPaths[allIcon]} labelMode={allText ? "all" : "icons"} active={value.length === options.length} onclick={() => onchange(value.length === options.length ? [] : options.map(option => option.value))} />
    {#each options as option (option.value)}
      <UiSegmentedButton {size} label={option.label} text={option.label} path={option.icon ? iconPaths[option.icon] : undefined} style={optionColors(option.color)} labelMode="icons" active={value.includes(option.value)} onclick={() => onchange(value.includes(option.value) ? value.filter(item => item !== option.value) : [...value, option.value])} />
    {/each}
  {:else}
    <UiCheckboxButton compact label={allLabel} checked={value.length === options.length} onchange={checked => onchange(checked ? options.map(option => option.value) : [])} />
    {#each options as option (option.value)}
      <UiCheckboxButton compact label={option.label} path={option.icon ? iconPaths[option.icon] : undefined} style={optionColors(option.color)} checked={value.includes(option.value)} onchange={checked => onchange(checked ? [...value, option.value] : value.filter(item => item !== option.value))} />
    {/each}
  {/if}
</UiSegmentedGroup>
