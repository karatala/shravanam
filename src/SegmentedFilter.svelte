<script lang="ts" generics="Value extends string">
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiSegmentedGroup from "@karatala/ui-rachana/UiSegmentedGroup.svelte";
  let { label, value, options, allLabel, onchange }: { label: string; value: readonly Value[]; options: readonly { value: Value; label: string }[]; allLabel: string; onchange: (value: Value[]) => void } = $props();
</script>

<UiSegmentedGroup {label} class="is-compact">
  <UiCheckboxButton compact label={allLabel} checked={value.length === options.length} onchange={checked => onchange(checked ? options.map(option => option.value) : [])} />
  {#each options as option (option.value)}
    <UiCheckboxButton compact label={option.label} checked={value.includes(option.value)} onchange={checked => onchange(checked ? [...value, option.value] : value.filter(item => item !== option.value))} />
  {/each}
</UiSegmentedGroup>
