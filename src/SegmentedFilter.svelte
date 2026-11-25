<script lang="ts" generics="Value extends string">
  import { releasePointerFocus } from "@karatala/dom-input";
  let { label, value, options, allLabel, onchange }: { label: string; value: readonly Value[]; options: readonly { value: Value; label: string }[]; allLabel: string; onchange: (value: Value[]) => void } = $props();
</script>

<div class="segments" role="group" aria-label={label}>
  <button type="button" class:selected={value.length === options.length} aria-pressed={value.length === options.length} onclick={() => onchange(value.length === options.length ? [] : options.map(option => option.value))} onpointerup={releasePointerFocus}>{allLabel}</button>
  {#each options as option (option.value)}
    <label class:selected={value.includes(option.value)}><input type="checkbox" checked={value.includes(option.value)} onchange={event => onchange(event.currentTarget.checked ? [...value, option.value] : value.filter(item => item !== option.value))} onpointerup={releasePointerFocus} /><span>{option.label}</span></label>
  {/each}
</div>

<style>
  .segments { display: inline-flex; flex-wrap: wrap; gap: 2px; padding: 2px; max-width: 100%; border-radius: 4px; background: var(--ui-control-surface); }
  label, button { position: relative; display: inline-flex; align-items: center; min-height: 26px; margin: 0; padding: 3px 7px; border: none; border-radius: 3px; background: transparent; color: var(--ui-text-muted); font: inherit; font-size: 11px; line-height: 18px; cursor: pointer; }
  input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
  .selected { color: var(--ui-accent); background: var(--ui-selected-surface); }
  label:has(input:focus-visible), button:focus-visible { outline: 2px solid var(--ui-accent); outline-offset: 2px; }
</style>
