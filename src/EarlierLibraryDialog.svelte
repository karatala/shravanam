<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import { formatDateTime } from "@karatala/karatala-ts/date-format";
  import { dateFormat } from "./date-format";
  import type { EarlierLibrary, LibraryFacts } from "./data/folder-sync";
  import ErrorNotice from "./ErrorNotice.svelte";
  import BusyButton from "./BusyButton.svelte";

  let { earlier, busy, failure, russian, onanswer, onclose }: { earlier: EarlierLibrary; busy: boolean; failure: string; russian: boolean; /** The place of the chosen library, or null to keep the one on the phone. */ onanswer: (take: number | null) => Promise<void>; onclose: () => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const newest = () => earlier.there.reduce((best, library, idx) => library.readable && (best < 0 || library.changed > earlier.there[best].changed) ? idx : best, -1);
  let selected = $state(newest()), answer = $state<number | null>(null);
  const library = $derived(earlier.there[selected]);
  const reply = (take: number | null) => { answer = take; void onanswer(take); };
  /** For example "112 recordings, changed Dec 25 23:43". */
  function facts(library: LibraryFacts) {
    const count = library.recordings, tens = count % 100, ones = count % 10;
    const recordings = russian ? `${count} ${tens >= 11 && tens <= 14 ? "записей" : ones === 1 ? "запись" : ones >= 2 && ones <= 4 ? "записи" : "записей"}` : `${count} ${count === 1 ? "recording" : "recordings"}`;
    return `${recordings}, ${library.changed ? `${text("changed", "изменена")} ${formatDateTime(library.changed, $dateFormat, russian ? "ru" : "en")}` : text("change time unknown", "время изменения неизвестно")}`;
  }
</script>

<UiModalDialog title={text("Which library to use?", "Какую оставить?")} layoutKey="earlier-library" onclose={() => { if (!busy) onclose(); }}>
  <ErrorNotice message={failure} action={{ label: text("Retry", "Повторить"), run: () => onanswer(answer) }} />
  <p><strong>{text("Library on the phone", "Библиотека на телефоне")}:</strong> {facts(earlier.here)}</p>
  {#if earlier.there.length > 1}<UiSelect label={text("Library in the folder", "Библиотека в папке")} value={String(selected)} disabled={busy} onchange={event => { selected = Number(event.currentTarget.value); }}>{#each earlier.there as item, idx (idx)}<option value={String(idx)} disabled={!item.readable}>{item.folder}{item.readable ? "" : text(" - cannot be read", " - не читается")}</option>{/each}</UiSelect>{/if}
  <p><strong>{text(`In the folder “${library.folder}”`, `В папке «${library.folder}»`)}:</strong> {facts(library)}{library.own ? "" : text(", possibly from another device", ", возможно с другого устройства")}</p>
  <p class="muted">{text("The library from the folder replaces the library and settings on this phone, and the app opens again. The data of the phone stays in the app as a copy. The files in the folder do not change.", "Библиотека из папки заменит библиотеку и настройки на телефоне, и приложение откроется заново. Данные телефона останутся в приложении как копия. Файлы в папке не изменятся.")}</p>
  {#if earlier.exchange}<p class="muted">{text("After both answers the folder is used for the exchange between devices.", "После любого ответа папка будет использоваться для обмена между устройствами.")}</p>{/if}
  {#snippet actions()}
    <UiButton size="medium" label={text("Keep the library of the phone", "Оставить библиотеку телефона")} text={text("Keep the phone's", "Оставить на телефоне")} disabled={busy} onclick={() => reply(null)} />
    <BusyButton busy={busy && answer !== null} label={text("Taking the library from the folder…", "Беру библиотеку из папки…")}><UiButton size="medium" label={text("Replace with the library from the folder", "Заменить библиотекой из папки")} text={text("Take from folder", "Взять из папки")} disabled={busy} onclick={() => reply(selected)} /></BusyButton>
  {/snippet}
</UiModalDialog>

<style>
  p { margin: var(--app-space-2) 0; font-size: var(--ui-font-normal); line-height: 1.5; }
  .muted { color: var(--karatala-color-muted); }
</style>
