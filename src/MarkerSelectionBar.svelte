<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import { iconPaths } from "./icon-paths";

  /** "Selected: N" with Copy, Delete and Clear in place of the details tabs (owner choice of 2026-12-29, menu 3). */
  let { russian, count, oncopy, ondelete, onclear }: { russian: boolean; count: number; oncopy: () => void; ondelete?: () => void; onclear: () => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
</script>

<div class="selection-bar" role="toolbar" aria-label={text("Selected markers", "Выбранные метки")}><span class="selection-text" role="status">{text(`Selected: ${count}`, `Выбрано: ${count}`)}</span>{#if count}<UiButton size="medium" variant="icon" label={text("Copy", "Копировать")} path={iconPaths.copy} onclick={oncopy} />{#if ondelete}<UiButton size="medium" variant="icon" label={text("Delete", "Удалить")} path={iconPaths.delete} onclick={ondelete} />{/if}{/if}<UiButton size="medium" variant="icon" label={text("Clear selection", "Снять выбор")} path={iconPaths.close} onclick={onclear} /></div>

<style>
  .selection-bar { display: flex; flex: 1; align-items: center; gap: var(--app-space-1); min-width: 0; min-height: var(--karatala-control-medium); animation: app-appear var(--app-motion) var(--app-motion-ease); }
  .selection-text { flex: 1; min-width: 0; font-weight: 600; }
</style>
