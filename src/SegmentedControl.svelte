<script lang="ts" generics="Value extends string | number | boolean">
  import UiSegmentedButton from "@karatala/ui-rachana/UiSegmentedButton.svelte";
  import UiSegmentedGroup from "@karatala/ui-rachana/UiSegmentedGroup.svelte";
  import { iconPaths, type IconName } from "./icon-paths";
  let { label, value, options, disabled = false, iconOnly = false, size, onchange }: {
    label: string; value: Value;
    options: readonly { value: Value; label: string; title?: string; icon?: IconName; disabled?: boolean }[];
    disabled?: boolean; iconOnly?: boolean; size?: number; onchange: (value: Value) => void;
  } = $props();
</script>

<UiSegmentedGroup {label} class="is-compact" hover="color">
  {#each options as option (String(option.value))}
    <UiSegmentedButton {size} labelMode={iconOnly ? "icons" : "all"} label={option.label} title={option.title} text={option.label} path={option.icon ? iconPaths[option.icon] : undefined} active={value === option.value} disabled={disabled || option.disabled} onclick={() => onchange(option.value)} />
  {/each}
</UiSegmentedGroup>
