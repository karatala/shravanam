<script lang="ts">
  import { Capacitor } from "@capacitor/core";
  import { untrack } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import InlineSpinner from "./InlineSpinner.svelte";
  import SettingsGroup from "./SettingsGroup.svelte";
  import { iconPaths } from "./icon-paths";
  import { requestLibrary } from "./library-client";
  import type { Library } from "./data/model";
  import { formatStorageBytes, libraryCounts, readStorageUsage, storagePartName, storageParts, storageTotal, type StorageUsage } from "./storage-usage";

  /** Settings Storage: how much space the application uses on this device, and how many records the library has. */
  let { active = false, russian, library = null }: { active?: boolean; russian: boolean; library?: Library | null } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const native = Capacitor.getPlatform() === "android" || !!window.shravanamDesktopHost || !!window.shravanamBunHost?.token;
  let usage = $state.raw<StorageUsage | null>(null), reading = $state(false), failed = $state(false);
  async function measure() {
    if (reading) return;
    reading = true; failed = false;
    try {
      if (native) usage = readStorageUsage(await requestLibrary({ type: "storage-usage" }));
      else { const estimate = await navigator.storage?.estimate?.(); usage = estimate ? readStorageUsage({ parts: {}, usedBytes: estimate.usage }) : null; }
    } catch { failed = true; }
    finally { reading = false; }
  }
  // The sizes change while the person is on other pages, so each opening of the section measures again.
  $effect(() => { if (active) untrack(() => void measure()); });
  const size = (value: number) => formatStorageBytes(value, russian);
  const shownParts = $derived(usage ? storageParts.filter(part => (usage!.parts[part] ?? 0) > 0) : []);
  const counts = $derived(libraryCounts(library));
  const countRows = $derived<[string, number][]>([
    [text("Recordings", "Записи"), counts.recordings], [text("In Trash", "В корзине"), counts.trashed], [text("Playlists", "Плейлисты"), counts.playlists], [text("Bookmarks", "Закладки"), counts.bookmarks],
    [text("Notes", "Заметки"), counts.notes], [text("Texts and subtitles", "Тексты и субтитры"), counts.texts], [text("Chapters", "Главы"), counts.chapters], [text("History entries", "Записи истории"), counts.history],
  ]);
</script>

{#if usage || reading}
  <SettingsGroup title={text("Used space", "Занятое место")}>
    {#snippet actions()}{#if reading}<InlineSpinner label={text("Measuring", "Измерение")} />{/if}<UiButton size="medium" variant="icon" path={iconPaths.refresh} label={text("Measure again", "Измерить снова")} disabled={reading} onclick={measure} />{/snippet}
    {#if usage}
      {#if usage.freeBytes !== undefined}<div class="setting-row natural"><span>{text("Free on the device", "Свободно на устройстве")}</span><span class="value">{size(usage.freeBytes)}</span></div>{/if}
      <div class="setting-row natural"><span>{text("Used by the application", "Занято приложением")}</span><span class="value">{size(storageTotal(usage))}</span></div>
      {#each shownParts as part (part)}<div class="setting-row natural part"><span>{storagePartName(part, russian)}</span><span class="value">{size(usage.parts[part] ?? 0)}</span></div>{/each}
    {/if}
  </SettingsGroup>
{/if}
{#if library}
  <SettingsGroup title={text("Library", "Библиотека")}>
    {#each countRows.filter(row => row[1] > 0) as row (row[0])}<div class="setting-row natural part"><span>{row[0]}</span><span class="value">{row[1]}</span></div>{/each}
  </SettingsGroup>
{/if}
<ErrorNotice message={failed ? text("Cannot measure the used space.", "Не удалось измерить занятое место.") : ""} action={{ label: text("Retry", "Повторить"), run: measure }} />

<style>
  .value { font-variant-numeric: tabular-nums; white-space: nowrap; user-select: text; }
  .setting-row.natural.part { min-height: 0; color: var(--karatala-color-muted); }
</style>
