<script lang="ts">
  import UiLoading from "@karatala/ui-rachana/UiLoading.svelte";

  // The loading state of a page or a list: shown in place of the content until its data is read, so an empty list always means "nothing here".
  let { label }: { label: string } = $props();
</script>

<div class="page-loading"><UiLoading {label} /><span aria-hidden="true">{label}</span></div>

<style>
  .page-loading { display: flex; align-items: center; justify-content: center; gap: var(--app-space-2); min-height: 160px; color: var(--karatala-color-muted); }
</style>
