<script lang="ts">
  import UiLoading from "@karatala/ui-rachana/UiLoading.svelte";

  // The shared UiLoading spinner at a small inline size for status lines and busy buttons.
  let { label, class: className = "" }: { label: string; class?: string } = $props();
</script>

<span class="inline-spinner {className}"><UiLoading {label} /></span>

<style>
  .inline-spinner { display: inline-flex; flex: none; width: 16px; height: 16px; vertical-align: middle; }
  .inline-spinner :global(.ui-loading) { width: 16px; height: 16px; min-height: 0; }
  .inline-spinner :global(.ui-loading svg) { width: 16px; height: 16px; }
</style>
