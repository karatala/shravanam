<script lang="ts" generics="Value extends string | number | boolean">
  import type { ComponentProps } from "svelte";
  import Icon from "./Icon.svelte";
  import { releasePointerFocus } from "@karatala/dom-input";
  let { label, value, options, disabled = false, onchange }: {
    label: string; value: Value;
    options: readonly { value: Value; label: string; title?: string; icon?: ComponentProps<typeof Icon>["name"]; disabled?: boolean }[];
    disabled?: boolean; onchange: (value: Value) => void;
  } = $props();
  const name = $props.id();
</script>

<div class="segments" role="radiogroup" aria-label={label}>
  {#each options as option (String(option.value))}
    <label class="segment" class:selected={value === option.value} class:disabled={disabled || option.disabled} title={option.title}>
      <input type="radio" {name} value={String(option.value)} checked={value === option.value} disabled={disabled || option.disabled} aria-label={option.title ?? option.label} onchange={() => onchange(option.value)} onpointerup={releasePointerFocus} />
      {#if option.icon}<Icon name={option.icon} size={18} />{/if}
      <span>{option.label}</span>
    </label>
  {/each}
</div>

<style>
  .segments { display: inline-flex; flex-wrap: wrap; align-items: stretch; gap: 2px; padding: 2px; min-width: 0; max-width: 100%; border-radius: 4px; background: var(--ui-control-surface); vertical-align: middle; }
  .segment { position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 4px; min-height: 26px; padding: 3px 7px; border-radius: 3px; color: var(--ui-text-muted); font-size: 12px; line-height: 18px; white-space: nowrap; }
  input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
  .segment.selected { color: var(--ui-accent); background: var(--ui-selected-surface); }
  .segment:hover:where([data-ui-hover="true"] *):not(.disabled) { background: var(--ui-control-hover); }
  .segment:has(input:focus-visible) { outline: 2px solid var(--ui-accent); outline-offset: 2px; }
  .segment.disabled { opacity: 0.45; }
  .segment.disabled input { cursor: default; }
</style>
